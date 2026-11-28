import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import type { AuthUser } from '../../auth/auth.decorators';
import { ChatService } from '../../chat/chat.service';
import {
  AgentContext,
  AgentResult,
  ASSISTANT_NAMES,
  Domain,
  emptyResult,
  Language,
} from '../contracts/agent.types';
import { detectLanguage } from './language-detector';
import { routeQuestion } from './intent-router';
import { SecurityAgent } from '../agents/security/security.agent';
import { RetrievalUnavailableError } from '../agents/legal/legal-rag.agent';
import { MarchesService } from '../marches/marches.service';
import { PassationAssistant } from '../assistants/passation.assistant';
import { ExecutionAssistant } from '../assistants/execution.assistant';
import { DirectionAssistant } from '../assistants/direction.assistant';
import { AssistantSupport } from '../assistants/assistant-support';
import { RESERVED_LABELS, t } from '../assistants/messages';

const MAX_QUESTION_LENGTH = 4000;
const DOMAINS: Domain[] = ['PASSATION', 'EXECUTION', 'DIRECTION', 'GENERAL'];

export interface AskInput {
  message?: string;
  chatId?: number | null;
  assistant?: string | null;
  marcheId?: number | null;
  language?: string | null;
}

/**
 * Majed Orchestrator: single entry point. Detects the language, routes the
 * request to the right business assistant, enforces the reserved-action rule
 * and the user's permissions, merges the result and records a full trace.
 */
@Injectable()
export class MajedOrchestrator {
  private readonly logger = new Logger(MajedOrchestrator.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly chat: ChatService,
    private readonly security: SecurityAgent,
    private readonly marches: MarchesService,
    private readonly passation: PassationAssistant,
    private readonly execution: ExecutionAssistant,
    private readonly direction: DirectionAssistant,
    private readonly support: AssistantSupport,
  ) {}

  async ask(user: AuthUser, input: AskInput, now = new Date()) {
    const started = Date.now();
    const message = (input?.message ?? '').trim();
    if (!message)
      throw new BadRequestException('Veuillez saisir une question.');
    if (message.length > MAX_QUESTION_LENGTH) {
      throw new BadRequestException(
        `La question est trop longue (${MAX_QUESTION_LENGTH} caractères maximum).`,
      );
    }
    const chatId = input.chatId ? Number(input.chatId) : undefined;
    if (chatId) await this.chat.getOwnedChat(user, chatId);

    const preferred = ['fr', 'ar', 'tn'].includes(String(input.language))
      ? (input.language as Language)
      : null;
    const lang = detectLanguage(message, preferred);
    const hintRaw = String(input.assistant || '').toUpperCase();
    const hint = DOMAINS.includes(hintRaw as Domain)
      ? (hintRaw as Domain)
      : null;
    const route = routeQuestion(message, hint);

    const ctx: AgentContext = {
      user,
      question: message,
      lang,
      route,
      chatId,
      history: chatId ? await this.chat.recentTurns(chatId) : [],
      trace: [
        {
          agent: 'Orchestrator',
          action: 'route',
          ok: true,
          ms: 0,
          detail: `langue=${lang.language} (${lang.script}) intention=${route.intent} domaine=${route.domain} confiance=${route.confidence.toFixed(2)}${route.matched.length ? ` mots-clés=${route.matched.slice(0, 4).join(' | ')}` : ''}`,
        },
      ],
      now,
    };

    let result: AgentResult;
    try {
      ctx.marcheId = await this.resolveMarche(user, input.marcheId, message);
      result = await this.dispatch(ctx);
    } catch (error: any) {
      if (error instanceof RetrievalUnavailableError) {
        throw new ServiceUnavailableException(
          'La base de connaissances est momentanément indisponible (recherche sémantique). Veuillez réessayer dans quelques instants.',
        );
      }
      if (
        error instanceof ForbiddenException ||
        error instanceof NotFoundException
      ) {
        result = emptyResult(route.domain, route.intent, error.message);
        result.status = 'FORBIDDEN';
      } else if (error instanceof HttpException) {
        throw error;
      } else {
        this.logger.error(
          `Orchestration failed: ${error?.message}`,
          error?.stack,
        );
        throw new ServiceUnavailableException(
          'Majed n’a pas pu traiter la demande. Veuillez réessayer.',
        );
      }
    }

    if (route.overriddenHint && result.status !== 'BLOCKED_ACTION') {
      result.answer = `_${t(lang.templateLanguage, 'routedNotice', { assistant: result.assistant })}_\n\n${result.answer}`;
    }
    result.agents = ['Orchestrator', ...new Set(result.agents)];

    const durationMs = Date.now() - started;
    const run = await this.db.agentRun.create({
      data: {
        userId: user.id,
        question: message,
        language: lang.language,
        domain: result.domain,
        assistant: result.assistant,
        intent: result.intent,
        status: result.status,
        agents: result.agents,
        trace: {
          steps: ctx.trace,
          routing: route,
          marcheId: ctx.marcheId ?? null,
          calculations: result.calculations,
          data: result.data ?? null,
          warnings: result.warnings,
          missing: result.missing,
          humanValidation: result.humanValidation ?? null,
        } as any,
        durationMs,
      },
    });

    const saved = await this.chat.saveTurn(user, chatId, message, {
      answer: result.answer,
      sources: result.sources,
      noSource: result.status === 'NO_SOURCE' && result.sources.length === 0,
      assistant: result.assistant,
      intent: result.intent,
      language: lang.language,
      agentRunId: run.id,
    });

    return {
      // Existing /chat contract
      answer: result.answer,
      sources: result.sources,
      chatId: saved.chatId,
      conversationId: saved.conversationId,
      noSource: result.status === 'NO_SOURCE' && result.sources.length === 0,
      // Majed details
      majed: {
        agentRunId: run.id,
        status: result.status,
        domain: result.domain,
        assistant: result.assistant,
        intent: result.intent,
        language: lang.language,
        script: lang.script,
        marcheId: ctx.marcheId ?? null,
        agents: result.agents,
        calculations: result.calculations,
        data: result.data ?? null,
        missing: result.missing,
        warnings: [...new Set(result.warnings)],
        humanValidation: result.humanValidation ?? null,
        routing: {
          confidence: route.confidence,
          matched: route.matched,
          overriddenHint: route.overriddenHint ?? null,
        },
        trace: ctx.trace,
        durationMs,
      },
    };
  }

  private async resolveMarche(
    user: AuthUser,
    explicit: unknown,
    message: string,
  ) {
    if (explicit) {
      const id = Number(explicit);
      if (!Number.isInteger(id))
        throw new BadRequestException('Marché invalide.');
      await this.security.assertMarcheAccess(user, id);
      return id;
    }
    const found = await this.marches.findInText(user, message);
    return found?.id;
  }

  private async dispatch(ctx: AgentContext): Promise<AgentResult> {
    const { route, lang } = ctx;

    if (route.intent === 'RESERVED_ACTION') {
      const label =
        RESERVED_LABELS[route.reservedAction!] ?? RESERVED_LABELS.ATTRIBUTION;
      const r = emptyResult(route.domain, 'RESERVED_ACTION');
      r.status = 'BLOCKED_ACTION';
      r.answer = `${t(lang.templateLanguage, 'reserved', { action: label[lang.templateLanguage] })}\n\n${t(lang.templateLanguage, 'reservedOffer')}`;
      r.humanValidation = {
        required: true,
        reason: `Action réservée : ${label.fr}.`,
        type: route.reservedAction,
      };
      r.agents.push('Security');
      await this.security.log(ctx.user, 'RESERVED_ACTION_BLOCKED', 'DENIED', {
        action: route.reservedAction,
        question: ctx.question.slice(0, 300),
        resource: ctx.marcheId ? 'Marche' : undefined,
        resourceId: ctx.marcheId,
      });
      return r;
    }

    if (route.intent === 'CLARIFY') {
      const r = emptyResult(
        'GENERAL',
        'CLARIFY',
        t(lang.templateLanguage, 'clarify'),
      );
      r.status = 'NEED_INFO';
      return r;
    }

    switch (route.domain) {
      case 'PASSATION':
        return this.passation.handle(ctx);
      case 'EXECUTION':
        return this.execution.handle(ctx);
      case 'DIRECTION':
        return this.direction.handle(ctx);
      default: {
        const r = await this.support.legalAnswer(ctx, 'GENERAL');
        r.assistant = ASSISTANT_NAMES.GENERAL;
        return r;
      }
    }
  }
}
