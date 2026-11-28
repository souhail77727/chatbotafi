import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { AuthUser } from '../auth/auth.decorators';
import type { AnswerSource } from '../majed/contracts/agent.types';

export type { AnswerSource };

const HISTORY_TURNS = 3;

export interface TurnToSave {
  answer: string;
  sources: AnswerSource[];
  noSource: boolean;
  assistant?: string;
  intent?: string;
  language?: string;
  agentRunId?: number;
}

/**
 * Conversations: per-user chats and turns (the audit journal of section XI).
 * Answers are produced by the Majed orchestrator (POST /chat and
 * POST /majed/ask); this service stores and reads them.
 */
@Injectable()
export class ChatService {
  constructor(private databaseService: DatabaseService) {}

  /** Last turns of a chat that had sources, for follow-up questions. */
  async recentTurns(chatId: number) {
    const history = await this.databaseService.conversation.findMany({
      where: { chatId, noSource: false },
      orderBy: { createdAt: 'desc' },
      take: HISTORY_TURNS,
      select: { question: true, answer: true },
    });
    return history.reverse();
  }

  /** A new chat is only created once an answer exists (no empty chats on errors). */
  async saveTurn(
    user: AuthUser,
    chatId: number | undefined,
    question: string,
    turn: TurnToSave,
  ) {
    let id = chatId;
    if (!id) {
      const chat = await this.databaseService.chat.create({
        data: { title: question.substring(0, 60), userId: user.id },
      });
      id = chat.id;
    }
    const saved = await this.databaseService.conversation.create({
      data: {
        chatId: id,
        question,
        answer: turn.answer,
        sources: turn.sources as any,
        noSource: turn.noSource,
        userId: user.id,
        assistant: turn.assistant ?? null,
        intent: turn.intent ?? null,
        language: turn.language ?? null,
        agentRunId: turn.agentRunId ?? null,
      },
    });
    return { chatId: id, conversationId: saved.id };
  }

  createNewChat(user: AuthUser) {
    return this.databaseService.chat.create({
      data: { title: 'Nouvelle conversation', userId: user.id },
    });
  }

  getChats(user: AuthUser) {
    return this.databaseService.chat.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      select: { id: true, title: true, createdAt: true },
    });
  }

  async getChatHistory(user: AuthUser, chatId: number) {
    await this.getOwnedChat(user, chatId);
    const turns = await this.databaseService.conversation.findMany({
      where: { chatId },
      orderBy: { createdAt: 'asc' },
    });
    // Attach the Majed routing details (calculations, warnings, agents).
    const ids = turns
      .map((t) => t.agentRunId)
      .filter((id): id is number => !!id);
    const runs = ids.length
      ? await this.databaseService.agentRun.findMany({
          where: { id: { in: ids } },
        })
      : [];
    const byId = new Map(runs.map((r) => [r.id, r]));
    return turns.map((t) => {
      const run = t.agentRunId ? byId.get(t.agentRunId) : undefined;
      const trace = (run?.trace ?? {}) as Record<string, any>;
      return {
        ...t,
        majed: run
          ? {
              agentRunId: run.id,
              status: run.status,
              domain: run.domain,
              assistant: run.assistant,
              intent: run.intent,
              language: run.language,
              agents: run.agents,
              calculations: trace.calculations ?? [],
              data: trace.data ?? null,
              missing: trace.missing ?? [],
              warnings: trace.warnings ?? [],
              humanValidation: trace.humanValidation ?? null,
              marcheId: trace.marcheId ?? null,
              trace: trace.steps ?? [],
              durationMs: run.durationMs,
            }
          : null,
      };
    });
  }

  async deleteChat(user: AuthUser, chatId: number) {
    await this.getOwnedChat(user, chatId);
    return this.databaseService.chat.delete({ where: { id: chatId } });
  }

  getHistory(user: AuthUser) {
    return this.databaseService.conversation.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: {
        id: true,
        chatId: true,
        question: true,
        answer: true,
        noSource: true,
        createdAt: true,
      },
    });
  }

  /** Report an erroneous answer (section XI: signalement et correction). */
  async flagConversation(user: AuthUser, id: number, feedback?: string) {
    const turn = await this.databaseService.conversation.findUnique({
      where: { id },
      include: { chat: { select: { userId: true } } },
    });
    if (!turn) throw new NotFoundException('Échange introuvable.');
    if (turn.chat.userId !== user.id && user.role !== 'ADMIN') {
      throw new ForbiddenException();
    }
    return this.databaseService.conversation.update({
      where: { id },
      data: {
        flagged: true,
        flaggedAt: new Date(),
        feedback: feedback?.trim().slice(0, 2000) || null,
      },
      select: { id: true, flagged: true, feedback: true, flaggedAt: true },
    });
  }

  /** Audit journal for administrators. */
  getAudit(options: { flaggedOnly?: boolean; take?: number }) {
    return this.databaseService.conversation.findMany({
      where: options.flaggedOnly ? { flagged: true } : {},
      orderBy: { createdAt: 'desc' },
      take: Math.min(options.take ?? 100, 500),
      include: { user: { select: { id: true, name: true, email: true } } },
    });
  }

  async getStats(user: AuthUser) {
    const scope = user.role === 'ADMIN' ? {} : { userId: user.id };
    const [conversations, chats, flagged, unanswered] = await Promise.all([
      this.databaseService.conversation.count({ where: scope }),
      this.databaseService.chat.count({ where: scope }),
      this.databaseService.conversation.count({
        where: { ...scope, flagged: true },
      }),
      this.databaseService.conversation.count({
        where: { ...scope, noSource: true },
      }),
    ]);
    return { conversations, chats, flagged, unanswered };
  }

  async getOwnedChat(user: AuthUser, chatId: number) {
    const chat = await this.databaseService.chat.findUnique({
      where: { id: chatId },
    });
    if (!chat) throw new NotFoundException('Conversation introuvable.');
    if (chat.userId !== user.id) throw new ForbiddenException();
    return chat;
  }
}
