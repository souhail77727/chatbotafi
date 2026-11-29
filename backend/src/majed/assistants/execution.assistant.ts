import { Injectable } from '@nestjs/common';
import {
  AgentContext,
  AgentResult,
  emptyResult,
  Intent,
  traced,
} from '../contracts/agent.types';
import { RulesService } from '../agents/rules/rules.service';
import { AnalyticsAgent } from '../agents/analytics/analytics.agent';
import { SecurityAgent } from '../agents/security/security.agent';
import { findRule } from '../agents/rules/rule-registry';
import { computeDeadline } from '../agents/rules/rules-engine';
import { diffCalendarDays, isoDay } from '../agents/rules/calendar';
import { normalize } from '../orchestrator/language-detector';
import { AssistantSupport } from './assistant-support';
import { fmtAmount, fmtDate, t } from './messages';

/**
 * Assistant Suivi d'exécution: orders of service, deadlines, delays,
 * penalties, payments, guarantees, receptions and final settlement. Every
 * figure comes from the Rules Engine applied to recorded data. Never approves
 * a statement, pronounces a reception or triggers a payment.
 */
export const EXECUTION_INTENTS: Intent[] = [
  'EXECUTION_STATUS',
  'PENALTY_CALC',
  'PAYMENT_DEADLINE',
  'FINAL_SETTLEMENT',
  'GUARANTEE_ALERTS',
];

@Injectable()
export class ExecutionAssistant {
  readonly name = "Assistant Suivi d'exécution";

  constructor(
    private readonly support: AssistantSupport,
    private readonly rules: RulesService,
    private readonly analytics: AnalyticsAgent,
    private readonly security: SecurityAgent,
  ) {}

  async handle(ctx: AgentContext): Promise<AgentResult> {
    const intent = ctx.route.intent;
    if (!EXECUTION_INTENTS.includes(intent)) {
      return this.support.legalAnswer(ctx, 'EXECUTION');
    }
    const lang = ctx.lang.templateLanguage;
    const canRead = this.security.can(ctx.user, 'MARCHES_READ');

    // Rule-only computations from a date given in the question.
    if (!ctx.marcheId) {
      if (
        (intent === 'PAYMENT_DEADLINE' || intent === 'FINAL_SETTLEMENT') &&
        ctx.route.entities.dates.length
      ) {
        return this.ruleFromQuestion(ctx);
      }
      if (intent === 'GUARANTEE_ALERTS' && canRead)
        return this.portfolioGuarantees(ctx);
      // Otherwise: answer the legal side, and ask for the contract.
      const r = await this.support.legalAnswer(ctx, 'EXECUTION');
      r.intent = intent;
      r.warnings.push(
        canRead ? t(lang, 'needMarche') : t(lang, 'noMarcheAccess'),
      );
      return r;
    }

    await this.security.assertMarcheAccess(ctx.user, ctx.marcheId);
    const [m] = await traced(ctx, 'Analytics', 'load_marche', () =>
      this.analytics.loadMarches(ctx.user, { id: ctx.marcheId }),
    );
    const r = emptyResult('EXECUTION', intent);
    r.agents.push('Analytics', 'RulesEngine');
    r.data = {
      marche: {
        id: m.id,
        reference: m.reference,
        objet: m.objet,
        status: m.status,
        isDemo: m.isDemo,
      },
    };
    if (m.isDemo) r.warnings.push(t(lang, 'demoData'));
    const head = `**${m.reference}** — ${m.objet}`;

    switch (intent) {
      case 'PENALTY_CALC': {
        const p = await traced(ctx, 'RulesEngine', 'PENALITE_RETARD', () =>
          this.rules.penalty(m, ctx.now),
        );
        r.calculations.push(p.situation.end.calculation);
        if (p.penalty) r.calculations.push(p.penalty);
        r.missing.push(...p.missing);
        r.warnings.push(
          ...p.situation.end.calculation.warnings,
          ...(p.penalty?.warnings ?? []),
        );
        await this.support.sourcesFor(ctx, r, r.calculations);
        r.answer = [
          head,
          ...r.calculations.map((c) => this.support.describe(c, lang)),
        ].join('\n\n');
        r.humanValidation = {
          required: true,
          reason:
            'L’application de pénalités est une décision du service habilité (BF14, BF18).',
          type: 'DECOMPTE',
        };
        break;
      }
      case 'FINAL_SETTLEMENT': {
        const def = m.receptions.find((x) => x.type === 'DEFINITIVE');
        if (!def) {
          r.missing.push('Date de la réception définitive (procès-verbal)');
        } else {
          r.calculations.push(
            await this.rules.deadline(
              'REGLEMENT_DEFINITIF_SOUMISSION',
              def.date,
            ),
          );
        }
        r.warnings.push(
          'Le délai d’examen de 20 jours (art. 104) court à partir de la réception de toutes les pièces par la commission : cette date doit être saisie lorsqu’elle est connue.',
        );
        await this.support.sourcesFor(ctx, r, [
          ...r.calculations,
          { source: { article: 'Art. 104' } } as any,
        ]);
        r.answer = [
          head,
          ...r.calculations.map((c) => this.support.describe(c, lang)),
        ].join('\n\n');
        break;
      }
      case 'PAYMENT_DEADLINE': {
        const opts = await this.rules.options();
        const lines: string[] = [head];
        if (!m.decomptes.length)
          r.missing.push(
            'Décomptes du marché (dates de dépôt, de constatation)',
          );
        for (const d of m.decomptes) {
          if (d.dateDepot && !d.dateConstatation) {
            const rule = findRule(
              m.nature === 'TRAVAUX'
                ? 'CONSTATATION_DECOMPTE_TRAVAUX'
                : 'CONSTATATION_FOURNITURES_SERVICES',
            )!;
            const c = computeDeadline(rule, d.dateDepot, opts);
            c.label = `${c.label} — décompte ${d.numero}`;
            r.calculations.push(c);
          }
          if (d.dateConstatation && !d.dateMandatement) {
            const c = computeDeadline(
              findRule('MANDATEMENT')!,
              d.dateConstatation,
              opts,
            );
            c.label = `${c.label} — décompte ${d.numero}`;
            r.calculations.push(c);
          }
          lines.push(
            `- Décompte ${d.numero} (${d.type}) : ${fmtAmount(d.montant)}, statut déclaré ${d.status}${d.datePaiement ? `, payé le ${fmtDate(isoDay(d.datePaiement))}` : ''}`,
          );
        }
        if (m.nature !== 'TRAVAUX') {
          r.warnings.push(
            'Pour les fournitures et services, le délai de constatation court à partir de la livraison : la date de dépôt saisie est utilisée à défaut.',
          );
        }
        await this.support.sourcesFor(ctx, r, r.calculations);
        r.answer = [
          ...lines,
          ...r.calculations.map((c) => this.support.describe(c, lang)),
        ].join('\n\n');
        break;
      }
      case 'GUARANTEE_ALERTS': {
        const lines = [head];
        if (!m.garanties.length)
          r.missing.push('Garanties du marché (type, montant, échéance)');
        for (const g of m.garanties) {
          const days = g.dateEcheance
            ? diffCalendarDays(ctx.now, g.dateEcheance)
            : null;
          lines.push(
            `- ${g.type} : ${fmtAmount(g.montant)}, échéance ${fmtDate(isoDay(g.dateEcheance))}${days != null ? (days < 0 ? ` (échue depuis ${-days} jours)` : ` (dans ${days} jours)`) : ''}, statut ${g.status}`,
          );
        }
        r.warnings.push(
          'Aucune restitution ni mainlevée n’est déclenchée par Majed : elles relèvent de l’acheteur public selon le CCAG et le marché.',
        );
        r.answer = lines.join('\n');
        break;
      }
      default: {
        const opts = await this.rules.options();
        const s = this.analytics.situation(m, ctx.now, opts);
        const exec = await this.rules.executionSituation(m, ctx.now);
        r.calculations.push(exec.end.calculation);
        r.missing.push(...s.missing);
        r.warnings.push(...s.warnings);
        const factors = this.analytics.riskFactors(m, s, ctx.now);
        r.answer = [
          head,
          `- Statut : ${m.status}`,
          `- Fin contractuelle calculée : ${fmtDate(s.endDate)}`,
          `- Retard : ${s.delayDays == null ? 'non calculable' : `${s.delayDays} jours${s.delayProvisional ? ' (à ce jour)' : ''}`}`,
          `- Avancement déclaré : ${m.avancementPhysique ?? '—'} % (prévu : ${m.avancementPrevu ?? '—'} %)`,
          `- Ordres de service : ${m.ordres.map((o) => `${o.numero} ${o.type} ${fmtDate(isoDay(o.date))}${o.validated ? '' : ' (non validé)'}`).join(' ; ') || 'aucun'}`,
          factors.length
            ? `\n**Points d’attention**\n${factors.map((f) => `- ${f.detail}`).join('\n')}`
            : '',
        ].join('\n');
        r.data = { ...(r.data as object), situation: s, factors };
        await this.support.sourcesFor(ctx, r, [
          { source: { article: 'Art. 83' } } as any,
        ]);
      }
    }
    return this.support.finish(r, ctx);
  }

  private async ruleFromQuestion(ctx: AgentContext) {
    const q = normalize(ctx.question);
    const lang = ctx.lang.templateLanguage;
    const code =
      ctx.route.intent === 'FINAL_SETTLEMENT'
        ? /examen|pieces|eclaircissements|الوثائق/.test(q)
          ? 'REGLEMENT_DEFINITIF_EXAMEN'
          : 'REGLEMENT_DEFINITIF_SOUMISSION'
        : /mandatement|التامير|الاذن بالدفع/.test(q)
          ? 'MANDATEMENT'
          : /motifs?|refus|اسباب/.test(q)
            ? 'NOTIFICATION_MOTIFS_REFUS'
            : /comptable|ordre de paiement|المحاسب/.test(q)
              ? 'PAIEMENT_COMPTABLE'
              : /travaux|اشغال/.test(q)
                ? 'CONSTATATION_DECOMPTE_TRAVAUX'
                : /fournitures|services|livraison/.test(q)
                  ? 'CONSTATATION_FOURNITURES_SERVICES'
                  : 'MANDATEMENT';
    const variant = /batiments? civils|maitre d'ouvrage delegue/.test(q)
      ? 'BATIMENTS_CIVILS_MOD'
      : undefined;
    const r = emptyResult('EXECUTION', ctx.route.intent);
    r.agents.push('RulesEngine');
    const calc = await traced(ctx, 'RulesEngine', code, () =>
      this.rules.deadline(code, ctx.route.entities.dates[0], variant),
    );
    r.calculations.push(calc);
    r.warnings.push(...calc.warnings);
    await this.support.sourcesFor(ctx, r, [calc]);
    r.answer = this.support.describe(calc, lang);
    return this.support.finish(r, ctx);
  }

  private async portfolioGuarantees(ctx: AgentContext) {
    const r = emptyResult('EXECUTION', 'GUARANTEE_ALERTS');
    r.agents.push('Analytics');
    const d = await traced(ctx, 'Analytics', 'deadlines', () =>
      this.analytics.deadlines(ctx.user, ctx.now, 60),
    );
    const items = d.items.filter((i) => i.type === 'GARANTIE');
    r.data = { items };
    r.answer = items.length
      ? `**Garanties arrivant à échéance dans les 60 jours (${items.length})**\n${items
          .map(
            (i) =>
              `- ${i.reference} : ${i.label}, le ${fmtDate(i.dueDate)} (${i.daysLeft < 0 ? `échue depuis ${-i.daysLeft} j` : `dans ${i.daysLeft} j`})`,
          )
          .join('\n')}`
      : 'Aucune garantie active n’arrive à échéance dans les 60 prochains jours parmi les marchés de votre périmètre.';
    return this.support.finish(r, ctx);
  }
}
