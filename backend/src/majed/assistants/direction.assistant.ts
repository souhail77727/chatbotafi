import { Injectable } from '@nestjs/common';
import {
  AgentContext,
  AgentResult,
  emptyResult,
  Intent,
  traced,
} from '../contracts/agent.types';
import { AnalyticsAgent } from '../agents/analytics/analytics.agent';
import { SecurityAgent } from '../agents/security/security.agent';
import { normalize } from '../orchestrator/language-detector';
import { AssistantSupport } from './assistant-support';
import { fmtAmount, fmtDate, t } from './messages';

/**
 * Assistant Direction Générale: consolidated view of the portfolio. Every
 * figure comes from the Analytics agent on recorded data, with its
 * definition; nothing is extrapolated. Restricted to the DG and admins.
 */
export const DIRECTION_INTENTS: Intent[] = [
  'PORTFOLIO_LATE',
  'PORTFOLIO_RISK',
  'PORTFOLIO_FINANCE',
  'PORTFOLIO_DEADLINES',
  'PORTFOLIO_SUMMARY',
];

const STATUS_LABELS: Record<string, string> = {
  PROGRAMME: 'Programmé',
  EN_PREPARATION: 'En préparation',
  PUBLIE: 'Publié',
  EN_EVALUATION: 'En évaluation',
  ATTRIBUE: 'Attribué',
  NOTIFIE: 'Notifié',
  EN_EXECUTION: 'En exécution',
  SUSPENDU: 'Suspendu',
  RECEPTION_PROVISOIRE: 'Réception provisoire',
  RECEPTION_DEFINITIVE: 'Réception définitive',
  CLOS: 'Clos',
  RESILIE: 'Résilié',
};

@Injectable()
export class DirectionAssistant {
  readonly name = 'Assistant Direction Générale';

  constructor(
    private readonly support: AssistantSupport,
    private readonly analytics: AnalyticsAgent,
    private readonly security: SecurityAgent,
  ) {}

  async handle(ctx: AgentContext): Promise<AgentResult> {
    const intent = ctx.route.intent;
    if (!DIRECTION_INTENTS.includes(intent)) {
      return this.support.legalAnswer(ctx, 'DIRECTION');
    }
    const lang = ctx.lang.templateLanguage;
    const r = emptyResult('DIRECTION', intent);
    r.agents.push('Security', 'Analytics');

    if (!this.security.can(ctx.user, 'PORTFOLIO')) {
      await this.security.log(ctx.user, 'DENIED:PORTFOLIO', 'DENIED', {
        intent,
      });
      r.status = 'FORBIDDEN';
      r.answer = t(lang, 'forbiddenPortfolio');
      return r;
    }

    const dash = await traced(ctx, 'Analytics', 'dashboard', () =>
      this.analytics.dashboard(ctx.user, ctx.now),
    );
    if (dash.nombreMarches === 0) {
      r.status = 'NO_SOURCE';
      r.answer = t(lang, 'noData');
      r.missing.push('Données des marchés (saisie ou import)');
      return r;
    }
    if (dash.demoData) r.warnings.push(t(lang, 'demoData'));

    switch (intent) {
      case 'PORTFOLIO_LATE': {
        const late = await traced(ctx, 'Analytics', 'late', () =>
          this.analytics.late(ctx.user, ctx.now),
        );
        r.data = late;
        r.answer = late.late.length
          ? `**Marchés en retard au ${fmtDate(late.asOf)} : ${late.late.length} sur ${late.analysed} en exécution**\n\n| Marché | Objet | Fin contractuelle | Retard |\n|---|---|---|---|\n${late.late
              .map(
                (s) =>
                  `| ${s.reference}${s.isDemo ? ' (démo)' : ''} | ${s.objet.slice(0, 60)} | ${fmtDate(s.endDate)} | ${s.delayDays} j${s.delayProvisional ? ' (à ce jour)' : ''} |`,
              )
              .join('\n')}`
          : `Aucun marché en retard au ${fmtDate(late.asOf)} parmi les ${late.analysed} marchés en exécution analysés.`;
        if (late.incomplete.length) {
          r.warnings.push(
            `${late.incomplete.length} marché(s) en exécution n’ont pas pu être analysés faute de données : ${late.incomplete.map((i) => `${i.reference} (${i.missing.join(', ')})`).join(' ; ')}.`,
          );
        }
        r.warnings.push(`Définition : ${late.definition}`);
        break;
      }
      case 'PORTFOLIO_RISK': {
        const risks = await traced(ctx, 'Analytics', 'risks', () =>
          this.analytics.risks(ctx.user, ctx.now),
        );
        r.data = risks;
        r.answer = risks.risks.length
          ? `**Marchés nécessitant une attention (${risks.risks.length})**\n\n${risks.risks
              .slice(0, 10)
              .map(
                (x) =>
                  `- **${x.reference}**${x.isDemo ? ' (démo)' : ''} — niveau ${x.niveau} (score ${x.score})\n${x.factors.map((f) => `  - ${f.detail}`).join('\n')}`,
              )
              .join('\n')}`
          : 'Aucun facteur de risque détecté sur les données enregistrées.';
        r.warnings.push(risks.definition);
        break;
      }
      case 'PORTFOLIO_FINANCE': {
        const q = normalize(ctx.question);
        const groupBy = /mois|mensuel|شهر/.test(q)
          ? 'month'
          : /annee|annuel|سنه/.test(q)
            ? 'year'
            : 'quarter';
        const f = await traced(ctx, 'Analytics', 'finance', () =>
          this.analytics.finance(ctx.user, groupBy),
        );
        r.data = f;
        r.answer = `**Engagements et paiements déclarés** (par ${groupBy === 'month' ? 'mois' : groupBy === 'year' ? 'année' : 'trimestre'})\n\n- Engagements : ${fmtAmount(f.totalEngagements)}\n- Paiements déclarés : ${fmtAmount(f.totalPaiements)}\n- Taux de paiement : ${f.tauxPaiement ?? '—'} %\n\n| Période | Engagements | Paiements |\n|---|---|---|\n${f.periods.map((p) => `| ${p.period} | ${fmtAmount(p.engagements)} | ${fmtAmount(p.paiements)} |`).join('\n') || '| — | — | — |'}`;
        r.warnings.push(
          `Engagements : ${f.definitions.engagements}`,
          `Paiements : ${f.definitions.paiements}`,
        );
        if (f.missing.length) r.missing.push(...f.missing.slice(0, 10));
        break;
      }
      case 'PORTFOLIO_DEADLINES': {
        const d = await traced(ctx, 'Analytics', 'deadlines', () =>
          this.analytics.deadlines(ctx.user, ctx.now, 60),
        );
        r.data = d;
        r.answer = d.items.length
          ? `**Échéances des 60 prochains jours (${d.items.length})**\n\n| Date | Marché | Échéance | Fondement |\n|---|---|---|---|\n${d.items
              .map(
                (i) =>
                  `| ${fmtDate(i.dueDate)}${i.daysLeft < 0 ? ' (dépassée)' : ''} | ${i.reference} | ${i.label} | ${i.basis} |`,
              )
              .join('\n')}`
          : 'Aucune échéance calculable dans les 60 prochains jours.';
        break;
      }
      default: {
        const [late, risks] = await Promise.all([
          traced(ctx, 'Analytics', 'late', () =>
            this.analytics.late(ctx.user, ctx.now),
          ),
          traced(ctx, 'Analytics', 'risks', () =>
            this.analytics.risks(ctx.user, ctx.now),
          ),
        ]);
        r.data = { dashboard: dash, late, risks };
        const status = Object.entries(dash.parStatut)
          .map(([k, v]) => `${STATUS_LABELS[k] ?? k} : ${v}`)
          .join(' · ');
        const high = risks.risks.filter((x) => x.niveau === 'ELEVE');
        r.answer = [
          `**Synthèse du portefeuille des marchés au ${fmtDate(dash.asOf)}** — projet de note pour la Direction Générale`,
          `1. **Portefeuille** : ${dash.nombreMarches} marchés (${status}).`,
          `2. **Montants** : ${fmtAmount(dash.montantContrats)} de contrats ; engagements ${fmtAmount(dash.engagements)} ; paiements déclarés ${fmtAmount(dash.paiementsDeclares)} (taux ${dash.tauxPaiement ?? '—'} %).`,
          `3. **Exécution** : ${dash.marchesEnExecution} marchés en exécution, avancement moyen déclaré ${dash.avancementMoyen ?? '—'} %, ${dash.marchesEnRetard} en retard${dash.marchesDonneesIncompletes ? `, ${dash.marchesDonneesIncompletes} sans données suffisantes pour le calcul` : ''}.`,
          `4. **Points d’attention** : ${high.length ? high.map((h) => `${h.reference} (${h.factors.map((f) => f.code.toLowerCase().replace(/_/g, ' ')).join(', ')})`).join(' ; ') : 'aucun marché à risque élevé'}.`,
          dash.ecartProgrammation.marches
            ? `5. **Programmation** : écart moyen de ${dash.ecartProgrammation.moyenneJours} jours entre lancement prévu et réel (${dash.ecartProgrammation.marches} marchés renseignés).`
            : '5. **Programmation** : dates prévues et réelles de lancement non renseignées.',
          late.late.length
            ? `\nMarchés en retard : ${late.late.map((s) => `${s.reference} (${s.delayDays} j)`).join(', ')}.`
            : '',
        ].join('\n');
        r.warnings.push(
          'Projet de synthèse à valider : chaque chiffre provient des données saisies et de la définition indiquée dans le tableau de bord.',
        );
        if (dash.missing.length) r.missing.push(...dash.missing.slice(0, 10));
      }
    }
    return this.support.finish(r, ctx);
  }
}
