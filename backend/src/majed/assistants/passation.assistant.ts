import { Injectable } from '@nestjs/common';
import {
  AgentContext,
  AgentResult,
  emptyResult,
  Intent,
  traced,
} from '../contracts/agent.types';
import { RulesService } from '../agents/rules/rules.service';
import { normalize } from '../orchestrator/language-detector';
import type { Nature } from '../../tools/procedure-simplifiee';
import { AssistantSupport } from './assistant-support';
import { t } from './messages';

/**
 * Assistant Passation: from programming to notification. Uses the Legal RAG
 * agent for rules, the Rules Engine for thresholds and procedure deadlines,
 * and points to the offer comparison tool (Document Intelligence agent).
 * Never awards, eliminates, approves or notifies.
 */
export const PASSATION_INTENTS: Intent[] = [
  'LEGAL_QA',
  'THRESHOLD_CHECK',
  'PROCEDURE_DEADLINE',
  'DOSSIER_CHECKLIST',
  'OFFER_COMPARISON',
];

export function detectNature(question: string): {
  nature: Nature | null;
  tic: boolean;
} {
  const q = normalize(question);
  const tic =
    /informatique|\btic\b|technologies de (l'information|la communication)|logiciel|المعلوماتي|تكنولوجيات/.test(
      q,
    );
  const nature: Nature | null = /travaux|اشغال|تهيئه|بناء/.test(q)
    ? 'TRAVAUX'
    : /etudes?\b|دراس/.test(q)
      ? 'ETUDES'
      : /fournitures?|equipements?|acquisition|اقتناء|تزويد|معدات/.test(q)
        ? 'FOURNITURES'
        : /services?|prestations?|خدمات/.test(q)
          ? 'SERVICES'
          : null;
  return { nature, tic };
}

@Injectable()
export class PassationAssistant {
  readonly name = 'Assistant Passation';

  constructor(
    private readonly support: AssistantSupport,
    private readonly rules: RulesService,
  ) {}

  async handle(ctx: AgentContext): Promise<AgentResult> {
    switch (ctx.route.intent) {
      case 'THRESHOLD_CHECK':
        return this.threshold(ctx);
      case 'PROCEDURE_DEADLINE':
        return this.procedureDeadline(ctx);
      case 'DOSSIER_CHECKLIST': {
        const r = await this.support.legalAnswer(ctx, 'PASSATION');
        r.intent = 'DOSSIER_CHECKLIST';
        r.warnings.push(t(ctx.lang.templateLanguage, 'checklistNote'));
        return r;
      }
      case 'OFFER_COMPARISON': {
        const r = emptyResult(
          'PASSATION',
          'OFFER_COMPARISON',
          t(ctx.lang.templateLanguage, 'offerTool'),
        );
        r.status = 'NEED_INFO';
        r.data = {
          tool: '/outils#offres',
          api: 'POST /majed/tools/offers/compare',
        };
        r.agents.push('DocumentIntelligence');
        return r;
      }
      default:
        return this.support.legalAnswer(ctx, 'PASSATION');
    }
  }

  private async threshold(ctx: AgentContext): Promise<AgentResult> {
    const lang = ctx.lang.templateLanguage;
    const r = emptyResult('PASSATION', 'THRESHOLD_CHECK');
    r.agents.push('RulesEngine');
    const { nature, tic } = detectNature(ctx.question);
    const amount = ctx.route.entities.amounts[0];
    if (!nature) {
      r.missing.push(t(lang, 'natureMissing'));
      return this.support.finish(r, ctx);
    }
    const calc = await traced(ctx, 'RulesEngine', 'SEUILS_ART_50', () =>
      this.rules.article50(nature, tic, amount),
    );
    r.calculations.push(calc);
    await this.support.sourcesFor(ctx, r, [calc]);
    r.answer = this.support.describe(calc, lang);
    r.warnings.push(...calc.warnings);
    if (!/ttc/i.test(ctx.question)) {
      r.warnings.push(
        'Le montant saisi est supposé être la valeur estimée TTC (article 50).',
      );
    }
    return this.support.finish(r, ctx);
  }

  private pickRule(question: string): { code: string; variant?: string } {
    const q = normalize(question);
    if (/publication|publier|avis d'appel|اعلان|نشر/.test(q)) {
      return {
        code: 'PUBLICATION_AVIS_AO',
        variant: /urgence|استعجال/.test(q) ? 'URGENCE' : undefined,
      };
    }
    if (/commission de controle|avis de la commission|لجنه المراقبه/.test(q)) {
      return { code: 'AVIS_COMMISSION_CONTROLE' };
    }
    if (
      /procedure simplifiee|commission d'achats|الاجراءات المبسطه|لجنه الشراءات/.test(
        q,
      )
    ) {
      return { code: 'CONVOCATION_COMMISSION_ACHATS_PS' };
    }
    if (/rapport d'evaluation|تقرير التقييم/.test(q))
      return { code: 'RAPPORT_EVALUATION_INTERNE' };
    return { code: 'CONVOCATION_COMMISSION_OUVERTURE' };
  }

  private async procedureDeadline(ctx: AgentContext): Promise<AgentResult> {
    const lang = ctx.lang.templateLanguage;
    const r = emptyResult('PASSATION', 'PROCEDURE_DEADLINE');
    r.agents.push('RulesEngine');
    const { code, variant } = this.pickRule(ctx.question);
    const trigger = ctx.route.entities.dates[0];
    if (!trigger) {
      r.missing.push(t(lang, 'dateMissing'));
      return this.support.finish(r, ctx);
    }
    const calc = await traced(ctx, 'RulesEngine', code, () =>
      this.rules.deadline(code, trigger, variant),
    );
    r.calculations.push(calc);
    r.warnings.push(...calc.warnings);
    await this.support.sourcesFor(ctx, r, [calc]);
    if (calc.validation.status === 'BLOQUE') {
      r.status = 'NO_SOURCE';
      r.answer = `**${calc.label}** : ${calc.warnings[0]}`;
      return r;
    }
    r.answer = this.support.describe(calc, lang);
    return this.support.finish(r, ctx);
  }
}
