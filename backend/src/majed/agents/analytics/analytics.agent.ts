import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service';
import type { AuthUser } from '../../../auth/auth.decorators';
import { SecurityAgent } from '../security/security.agent';
import { RulesService } from '../rules/rules.service';
import {
  computeDeadline,
  computeDelay,
  computeExecutionEnd,
  EngineOptions,
} from '../rules/rules-engine';
import { ALERT_PARAMETERS, findRule } from '../rules/rule-registry';
import {
  addCalendarDays,
  diffCalendarDays,
  isoDay,
  toDay,
} from '../rules/calendar';

/**
 * Analytics agent: aggregates the procurement data actually recorded in the
 * database, within the user's scope. Every indicator carries its definition;
 * an indicator whose data is missing is reported as such, never estimated.
 */

export const EXECUTION_STATUSES = ['EN_EXECUTION', 'SUSPENDU', 'NOTIFIE'];
const CLOSED = ['CLOS', 'RESILIE'];

export const KPI_DEFINITIONS = {
  nombreMarches:
    'Nombre de marchés enregistrés dans le périmètre de l’utilisateur.',
  parStatut: 'Répartition par statut saisi dans la fiche du marché.',
  montantContrats:
    'Somme des montants contractuels saisis (marchés notifiés ou au-delà).',
  engagements:
    'Somme des montants contractuels des marchés notifiés, en exécution ou réceptionnés, augmentée des avenants approuvés. Définition à valider par la direction financière.',
  paiementsDeclares:
    'Somme des montants payés déclarés sur les décomptes (statut PAYE).',
  tauxPaiement: 'Paiements déclarés / engagements.',
  avancementMoyen:
    'Moyenne de l’avancement physique déclaré des marchés en exécution qui l’ont renseigné.',
  marchesEnRetard:
    'Marchés dont la date de fin contractuelle calculée (OS de démarrage + délai + suspensions + prolongations validées) est dépassée sans réception provisoire, ou dépassée à la date de réception provisoire.',
  ecartProgrammation:
    'Écart en jours entre la date prévue de lancement (plan prévisionnel) et la date réelle de lancement.',
};

type FullMarche = Awaited<ReturnType<AnalyticsAgent['loadMarches']>>[number];

export interface MarcheSituation {
  id: number;
  reference: string;
  objet: string;
  status: string;
  direction: string | null;
  isDemo: boolean;
  montantContrat: number | null;
  endDate: string | null;
  delayDays: number | null;
  delayProvisional: boolean;
  suspensionOngoing: boolean;
  missing: string[];
  steps: string[];
  warnings: string[];
  avancementPhysique: number | null;
  avancementPrevu: number | null;
}

export interface RiskFactor {
  code: string;
  points: number;
  detail: string;
}

@Injectable()
export class AnalyticsAgent {
  constructor(
    private readonly db: DatabaseService,
    private readonly security: SecurityAgent,
    private readonly rules: RulesService,
  ) {}

  loadMarches(user: AuthUser, extra: Record<string, unknown> = {}) {
    return this.db.marche.findMany({
      where: { AND: [this.security.marcheScope(user), extra] },
      include: {
        ordres: true,
        avenants: true,
        decomptes: true,
        garanties: true,
        receptions: true,
      },
      orderBy: { reference: 'asc' },
    });
  }

  situation(m: FullMarche, now: Date, opts: EngineOptions): MarcheSituation {
    const end = computeExecutionEnd(
      {
        delaiExecution: m.delaiExecution,
        delaiUnite: m.delaiUnite,
        delaiSource: m.delaiSource,
        ordres: m.ordres,
        avenants: m.avenants,
        asOf: now,
      },
      opts,
    );
    const provisional = m.receptions.find((r) => r.type === 'PROVISOIRE');
    const delay = end.endDate
      ? computeDelay(end.endDate, provisional?.date ?? null, now)
      : null;
    return {
      id: m.id,
      reference: m.reference,
      objet: m.objet,
      status: m.status,
      direction: m.direction,
      isDemo: m.isDemo,
      montantContrat: m.montantContrat,
      endDate: end.calculation.result.date ?? null,
      delayDays: delay?.days ?? null,
      delayProvisional: delay?.provisional ?? false,
      suspensionOngoing: end.suspensionOngoing,
      missing: end.missing,
      steps: end.calculation.steps,
      warnings: end.calculation.warnings,
      avancementPhysique: m.avancementPhysique,
      avancementPrevu: m.avancementPrevu,
    };
  }

  private inExecution(m: { status: string }) {
    return [...EXECUTION_STATUSES, 'RECEPTION_PROVISOIRE'].includes(m.status);
  }

  async late(user: AuthUser, now: Date) {
    const opts = await this.rules.options();
    const marches = (await this.loadMarches(user)).filter((m) =>
      this.inExecution(m),
    );
    const situations = marches.map((m) => this.situation(m, now, opts));
    const late = situations
      .filter((s) => (s.delayDays ?? 0) > 0)
      .sort((a, b) => (b.delayDays ?? 0) - (a.delayDays ?? 0));
    const incomplete = situations.filter((s) => s.endDate === null);
    return {
      definition: KPI_DEFINITIONS.marchesEnRetard,
      asOf: isoDay(now),
      analysed: situations.length,
      late,
      incomplete: incomplete.map((s) => ({
        id: s.id,
        reference: s.reference,
        objet: s.objet,
        missing: s.missing,
      })),
    };
  }

  riskFactors(m: FullMarche, s: MarcheSituation, now: Date): RiskFactor[] {
    const f: RiskFactor[] = [];
    const reminder = ALERT_PARAMETERS.GUARANTEE_REMINDER_DAYS.value;
    const gap = ALERT_PARAMETERS.PROGRESS_GAP_POINTS.value;
    if ((s.delayDays ?? 0) > 0) {
      f.push({
        code: 'RETARD',
        points: (s.delayDays ?? 0) > 30 ? 4 : 3,
        detail: `Retard de ${s.delayDays} jours sur la date de fin contractuelle (${s.endDate})${s.delayProvisional ? ', mesuré à ce jour' : ''}.`,
      });
    }
    if (s.suspensionOngoing) {
      f.push({
        code: 'SUSPENSION',
        points: 2,
        detail: 'Exécution suspendue sans ordre de reprise.',
      });
    }
    if (
      m.avancementPrevu != null &&
      m.avancementPhysique != null &&
      m.avancementPrevu - m.avancementPhysique >= gap
    ) {
      f.push({
        code: 'ECART_AVANCEMENT',
        points: 2,
        detail: `Avancement réel ${m.avancementPhysique} % pour ${m.avancementPrevu} % prévu (écart ≥ ${gap} points, paramètre indicatif).`,
      });
    }
    for (const g of m.garanties.filter(
      (x) => x.status === 'ACTIVE' && x.dateEcheance,
    )) {
      const days = diffCalendarDays(now, g.dateEcheance!);
      if (days < 0) {
        f.push({
          code: 'GARANTIE_EXPIREE',
          points: 3,
          detail: `Garantie ${g.type} échue depuis le ${isoDay(g.dateEcheance)} et toujours active.`,
        });
      } else if (days <= reminder) {
        f.push({
          code: 'GARANTIE_PROCHE',
          points: 1,
          detail: `Garantie ${g.type} à échéance le ${isoDay(g.dateEcheance)} (dans ${days} jours).`,
        });
      }
    }
    for (const d of m.decomptes.filter(
      (x) => x.dateConstatation && !x.dateMandatement && x.status !== 'PAYE',
    )) {
      const limit = addCalendarDays(d.dateConstatation!, 30);
      if (toDay(now) > limit) {
        f.push({
          code: 'MANDATEMENT_EN_RETARD',
          points: 2,
          detail: `Décompte ${d.numero} constaté le ${isoDay(d.dateConstatation)} sans mandatement après 30 jours (art. 103) : intérêts moratoires possibles.`,
        });
      }
    }
    if (m.avenants.some((a) => a.status === 'PROJET')) {
      f.push({
        code: 'AVENANT_EN_ATTENTE',
        points: 1,
        detail: 'Avenant en projet, non approuvé.',
      });
    }
    if (this.inExecution(m) && s.missing.length) {
      f.push({
        code: 'DONNEES_MANQUANTES',
        points: 1,
        detail: `Données de suivi manquantes : ${s.missing.join(' ; ')}.`,
      });
    }
    return f;
  }

  async risks(user: AuthUser, now: Date) {
    const opts = await this.rules.options();
    const marches = (await this.loadMarches(user)).filter(
      (m) => !CLOSED.includes(m.status),
    );
    const scored = marches
      .map((m) => {
        const s = this.situation(m, now, opts);
        const factors = this.riskFactors(m, s, now);
        const score = factors.reduce((n, x) => n + x.points, 0);
        return {
          id: m.id,
          reference: m.reference,
          objet: m.objet,
          status: m.status,
          isDemo: m.isDemo,
          score,
          niveau: score >= 5 ? 'ELEVE' : score >= 3 ? 'MOYEN' : 'FAIBLE',
          factors,
        };
      })
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score);
    return {
      definition:
        'Score de pilotage indicatif : somme de points par facteur (retard 3-4, garantie échue 3, suspension 2, écart d’avancement 2, mandatement hors délai 2, garantie proche 1, avenant en attente 1, données manquantes 1). Niveau élevé ≥ 5, moyen ≥ 3. Pondérations à valider par l’AFI.',
      asOf: isoDay(now),
      analysed: marches.length,
      risks: scored,
    };
  }

  private period(date: Date, groupBy: string) {
    const d = toDay(date);
    const y = d.getUTCFullYear();
    if (groupBy === 'year') return `${y}`;
    if (groupBy === 'quarter')
      return `${y}-T${Math.floor(d.getUTCMonth() / 3) + 1}`;
    return `${y}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  }

  async finance(
    user: AuthUser,
    groupBy: 'month' | 'quarter' | 'year' = 'quarter',
  ) {
    const marches = await this.loadMarches(user);
    const engagements = new Map<string, number>();
    const paiements = new Map<string, number>();
    const missing: string[] = [];
    let totalEngage = 0;
    let totalPaye = 0;
    for (const m of marches) {
      if (
        [
          'PROGRAMME',
          'EN_PREPARATION',
          'PUBLIE',
          'EN_EVALUATION',
          'ATTRIBUE',
        ].includes(m.status)
      )
        continue;
      const amount =
        (m.montantContrat ?? 0) +
        m.avenants
          .filter((a) => a.status === 'APPROUVE')
          .reduce((s, a) => s + (a.montantDelta ?? 0), 0);
      if (!m.montantContrat)
        missing.push(`${m.reference} : montant du contrat non saisi`);
      if (!m.dateNotification)
        missing.push(`${m.reference} : date de notification non saisie`);
      totalEngage += amount;
      if (m.dateNotification && amount) {
        const p = this.period(m.dateNotification, groupBy);
        engagements.set(p, (engagements.get(p) ?? 0) + amount);
      }
      for (const d of m.decomptes.filter((x) => x.status === 'PAYE')) {
        const paid = d.montantPaye ?? d.montant;
        totalPaye += paid;
        if (d.datePaiement) {
          const p = this.period(d.datePaiement, groupBy);
          paiements.set(p, (paiements.get(p) ?? 0) + paid);
        } else {
          missing.push(
            `${m.reference} : décompte ${d.numero} payé sans date de paiement`,
          );
        }
      }
    }
    const periods = [
      ...new Set([...engagements.keys(), ...paiements.keys()]),
    ].sort();
    return {
      groupBy,
      definitions: {
        engagements: KPI_DEFINITIONS.engagements,
        paiements: KPI_DEFINITIONS.paiementsDeclares,
      },
      totalEngagements: Math.round(totalEngage * 1000) / 1000,
      totalPaiements: Math.round(totalPaye * 1000) / 1000,
      tauxPaiement: totalEngage
        ? Math.round((totalPaye / totalEngage) * 10000) / 100
        : null,
      periods: periods.map((p) => ({
        period: p,
        engagements: Math.round((engagements.get(p) ?? 0) * 1000) / 1000,
        paiements: Math.round((paiements.get(p) ?? 0) * 1000) / 1000,
      })),
      missing,
    };
  }

  /** Upcoming deadlines computed from the recorded events. */
  async deadlines(user: AuthUser, now: Date, horizonDays = 60) {
    const opts = await this.rules.options();
    const marches = await this.loadMarches(user, { status: { notIn: CLOSED } });
    const items: {
      marcheId: number;
      reference: string;
      type: string;
      label: string;
      dueDate: string;
      daysLeft: number;
      basis: string;
    }[] = [];
    const horizon = addCalendarDays(now, horizonDays);
    const push = (
      m: FullMarche,
      type: string,
      label: string,
      due: Date,
      basis: string,
    ) => {
      if (due > horizon) return;
      items.push({
        marcheId: m.id,
        reference: m.reference,
        type,
        label,
        dueDate: isoDay(due)!,
        daysLeft: diffCalendarDays(now, due),
        basis,
      });
    };
    for (const m of marches) {
      const s = this.situation(m, now, opts);
      if (
        s.endDate &&
        this.inExecution(m) &&
        !m.receptions.some((r) => r.type === 'PROVISOIRE')
      ) {
        push(
          m,
          'FIN_EXECUTION',
          'Fin contractuelle d’exécution',
          new Date(s.endDate),
          'Calcul OS + délai + suspensions + prolongations validées',
        );
      }
      for (const g of m.garanties.filter(
        (x) => x.status === 'ACTIVE' && x.dateEcheance,
      )) {
        push(
          m,
          'GARANTIE',
          `Échéance garantie ${g.type}`,
          g.dateEcheance!,
          'Date d’échéance saisie',
        );
      }
      for (const d of m.decomptes.filter(
        (x) => x.dateConstatation && !x.dateMandatement,
      )) {
        const c = computeDeadline(
          findRule('MANDATEMENT')!,
          d.dateConstatation!,
          opts,
        );
        push(
          m,
          'MANDATEMENT',
          `Mandatement décompte ${d.numero}`,
          new Date(c.result.date!),
          'Art. 103 : 30 jours après constatation',
        );
      }
      const def = m.receptions.find((r) => r.type === 'DEFINITIVE');
      if (def && !m.decomptes.some((d) => d.type === 'DEFINITIF')) {
        const c = computeDeadline(
          findRule('REGLEMENT_DEFINITIF_SOUMISSION')!,
          def.date,
          opts,
        );
        push(
          m,
          'REGLEMENT_DEFINITIF',
          'Soumission du règlement définitif',
          new Date(c.result.date!),
          'Art. 104 : 90 jours après réception définitive',
        );
      }
    }
    items.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    return { asOf: isoDay(now), horizonDays, items };
  }

  async dashboard(user: AuthUser, now: Date) {
    const opts = await this.rules.options();
    const marches = await this.loadMarches(user);
    const byStatus: Record<string, number> = {};
    let montantContrats = 0;
    for (const m of marches) {
      byStatus[m.status] = (byStatus[m.status] ?? 0) + 1;
      montantContrats += m.montantContrat ?? 0;
    }
    const exec = marches.filter((m) => this.inExecution(m));
    const situations = exec.map((m) => this.situation(m, now, opts));
    const withProgress = exec.filter((m) => m.avancementPhysique != null);
    const finance = await this.finance(user, 'quarter');
    const programmation = marches
      .filter((m) => m.datePrevueLancement && m.dateLancement)
      .map((m) => ({
        reference: m.reference,
        ecartJours: diffCalendarDays(m.datePrevueLancement!, m.dateLancement!),
      }));
    return {
      asOf: isoDay(now),
      definitions: KPI_DEFINITIONS,
      demoData: marches.some((m) => m.isDemo),
      nombreMarches: marches.length,
      parStatut: byStatus,
      montantContrats: Math.round(montantContrats * 1000) / 1000,
      engagements: finance.totalEngagements,
      paiementsDeclares: finance.totalPaiements,
      tauxPaiement: finance.tauxPaiement,
      avancementMoyen: withProgress.length
        ? Math.round(
            (withProgress.reduce((s, m) => s + m.avancementPhysique!, 0) /
              withProgress.length) *
              10,
          ) / 10
        : null,
      marchesEnExecution: exec.length,
      marchesEnRetard: situations.filter((s) => (s.delayDays ?? 0) > 0).length,
      marchesDonneesIncompletes: situations.filter((s) => s.endDate === null)
        .length,
      ecartProgrammation: {
        marches: programmation.length,
        moyenneJours: programmation.length
          ? Math.round(
              programmation.reduce((s, p) => s + p.ecartJours, 0) /
                programmation.length,
            )
          : null,
      },
      missing: finance.missing.slice(0, 20),
    };
  }
}
