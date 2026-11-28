import type {
  Calculation,
  RuleValidationStatus,
} from '../../contracts/agent.types';
import { checkArticle50, Nature } from '../../../tools/procedure-simplifiee';
import {
  addDays,
  addCalendarDays,
  diffCalendarDays,
  formatAmount,
  formatFr,
  isoDay,
  toDay,
  DayUnit,
} from './calendar';
import { DeadlineRule, PENALTY_CEILING_RULE } from './rule-registry';

/**
 * Pure, deterministic functions of the Majed rules engine. They take every
 * input explicitly (no database, no clock) so that each result can be
 * reproduced and tested. The LLM is never involved.
 */

export interface EngineOptions {
  holidays: Set<string>;
  /** "code@version" of the rules validated by AFI. */
  validated: Map<string, string | null>;
}

const UNIT_LABEL: Record<DayUnit, string> = {
  CALENDAIRES: 'jours calendaires',
  OUVRABLES: 'jours ouvrables',
  NON_PRECISE: 'jours',
};

export function validationOf(
  code: string,
  version: string,
  opts: EngineOptions,
  blocked?: string,
): { status: RuleValidationStatus; validatedAt?: string | null } {
  if (blocked) return { status: 'BLOQUE' };
  const key = `${code}@${version}`;
  return opts.validated.has(key)
    ? { status: 'VALIDE_AFI', validatedAt: opts.validated.get(key) ?? null }
    : { status: 'A_VALIDER' };
}

function commonWarnings(unit: DayUnit, opts: EngineOptions): string[] {
  const w: string[] = [];
  if (unit === 'NON_PRECISE') {
    w.push(
      'Le texte ne précise pas s’il s’agit de jours calendaires ou ouvrables : échéance calculée en jours calendaires, à titre indicatif.',
    );
  }
  if (unit === 'OUVRABLES' && opts.holidays.size === 0) {
    w.push(
      'Aucun jour férié officiel n’est enregistré : seuls les samedis et dimanches sont exclus. Saisir le calendrier officiel pour un calcul exact.',
    );
  }
  w.push(
    'Convention de computation (jour du fait générateur exclu, échéance non reportée si elle tombe un jour non ouvré) à confirmer par l’AFI.',
  );
  return w;
}

/** A regulatory or internal deadline from the registry. */
export function computeDeadline(
  rule: DeadlineRule,
  trigger: Date,
  opts: EngineOptions,
  variantKey?: string,
): Calculation {
  const validation = validationOf(rule.code, rule.version, opts, rule.blocked);
  const variant = rule.variants?.find((v) => v.key === variantKey);
  const days = variant?.days ?? rule.days;
  const base: Omit<Calculation, 'result' | 'steps' | 'warnings'> = {
    ruleCode: rule.code,
    ruleVersion: rule.version,
    label: rule.label,
    category: rule.source.kind,
    source: rule.source,
    validation,
    inputs: {
      faitGenerateur: rule.trigger,
      dateFaitGenerateur: isoDay(trigger),
      duree: days,
      unite: rule.unit,
      sens: rule.direction === 'BEFORE' ? 'avant' : 'après',
      ...(variant ? { cas: variant.label } : {}),
    },
  };

  if (rule.blocked) {
    return {
      ...base,
      steps: [],
      result: { date: null, days: null },
      warnings: [rule.blocked],
    };
  }

  const signed = rule.direction === 'BEFORE' ? -days : days;
  const date = addDays(trigger, signed, rule.unit, opts.holidays);
  const verb =
    rule.nature === 'DELAI_MINIMUM'
      ? rule.direction === 'BEFORE'
        ? 'au plus tard le'
        : 'au plus tôt le'
      : 'au plus tard le';

  return {
    ...base,
    steps: [
      `Fait générateur : ${rule.trigger} = ${formatFr(trigger)}`,
      `${rule.direction === 'BEFORE' ? '−' : '+'} ${days} ${UNIT_LABEL[rule.unit]}${variant ? ` (${variant.label})` : ''}`,
      `Échéance : ${verb} ${formatFr(date)}`,
    ],
    result: { date: isoDay(date), days },
    warnings: [...commonWarnings(rule.unit, opts), ...(rule.notes ?? [])],
  };
}

export interface OrdreServiceInput {
  numero: string;
  type: string;
  date: Date;
  jours?: number | null;
  validated: boolean;
}

export interface ExecutionInput {
  delaiExecution?: number | null;
  delaiUnite?: string | null;
  delaiSource?: string | null;
  ordres: OrdreServiceInput[];
  avenants: { numero: string; joursDelta?: number | null; status: string }[];
  asOf: Date;
}

export interface ExecutionEndResult {
  calculation: Calculation;
  missing: string[];
  endDate: Date | null;
  startDate: Date | null;
  suspendedDays: number;
  extensionDays: number;
  suspensionOngoing: boolean;
}

/** Contractual end date: start order + period + suspensions + extensions. */
export function computeExecutionEnd(
  input: ExecutionInput,
  opts: EngineOptions,
): ExecutionEndResult {
  const missing: string[] = [];
  const warnings: string[] = [];
  const steps: string[] = [];

  const unit: DayUnit | null =
    input.delaiUnite === 'CALENDAIRES' || input.delaiUnite === 'OUVRABLES'
      ? input.delaiUnite
      : null;
  if (!input.delaiExecution) missing.push('Délai d’exécution contractuel');
  if (!unit) {
    missing.push(
      'Unité du délai d’exécution (jours calendaires ou ouvrables, selon le marché)',
    );
  }

  const ordres = [...input.ordres].sort(
    (a, b) => toDay(a.date).getTime() - toDay(b.date).getTime(),
  );
  const ignored = ordres.filter((o) => !o.validated);
  if (ignored.length) {
    warnings.push(
      `Ordres de service non validés, non pris en compte : ${ignored
        .map((o) => `${o.numero} (${o.type}, ${formatFr(o.date)})`)
        .join(', ')}.`,
    );
  }
  const valid = ordres.filter((o) => o.validated);
  const start = valid.find((o) => o.type === 'DEMARRAGE');
  if (!start) {
    missing.push('Ordre de service de démarrage validé (date de commencement)');
  }

  const calc = (result: Calculation['result']): Calculation => ({
    ruleCode: 'FIN_EXECUTION_CONTRACTUELLE',
    ruleVersion: '1',
    label: 'Date de fin contractuelle d’exécution',
    category: 'CONTRACTUEL',
    source: {
      text: input.delaiSource || 'Pièces du marché (délai d’exécution)',
      article: 'Art. 83 du décret n° 2014-1039 et clauses du marché',
      version: 'Selon le marché et ses avenants approuvés',
      kind: 'CONTRACTUEL',
    },
    validation: validationOf('FIN_EXECUTION_CONTRACTUELLE', '1', opts),
    inputs: {
      delaiExecution: input.delaiExecution ?? null,
      unite: input.delaiUnite ?? null,
      ordreDemarrage: start
        ? `${start.numero} du ${formatFr(start.date)}`
        : null,
      dateReference: isoDay(input.asOf),
    },
    steps,
    result,
    warnings,
  });

  if (missing.length || !start || !unit || !input.delaiExecution) {
    return {
      calculation: calc({ date: null }),
      missing,
      endDate: null,
      startDate: start ? toDay(start.date) : null,
      suspendedDays: 0,
      extensionDays: 0,
      suspensionOngoing: false,
    };
  }

  steps.push(`Démarrage : ${start.numero} du ${formatFr(start.date)}`);
  let end = addDays(start.date, input.delaiExecution, unit, opts.holidays);
  steps.push(
    `+ ${input.delaiExecution} ${UNIT_LABEL[unit]} → ${formatFr(end)}`,
  );

  // Suspensions: ARRET → next REPRISE (validated orders only).
  let suspendedDays = 0;
  let suspensionOngoing = false;
  let openStop: OrdreServiceInput | null = null;
  for (const o of valid) {
    if (o.type === 'ARRET' && !openStop) openStop = o;
    else if (o.type === 'REPRISE' && openStop) {
      const d = diffCalendarDays(openStop.date, o.date);
      suspendedDays += d;
      steps.push(
        `Suspension ${openStop.numero} (${formatFr(openStop.date)}) → reprise ${o.numero} (${formatFr(o.date)}) : + ${d} jours calendaires`,
      );
      openStop = null;
    }
  }
  if (openStop) {
    suspensionOngoing = true;
    const d = Math.max(0, diffCalendarDays(openStop.date, input.asOf));
    suspendedDays += d;
    steps.push(
      `Suspension en cours depuis ${openStop.numero} (${formatFr(openStop.date)}) : + ${d} jours au ${formatFr(input.asOf)}`,
    );
    warnings.push(
      'Exécution suspendue sans ordre de reprise : la date de fin est provisoire.',
    );
  }
  if (suspendedDays) end = addCalendarDays(end, suspendedDays);

  // Extensions: validated PROLONGATION orders and approved amendments.
  let extensionDays = 0;
  for (const o of valid.filter((v) => v.type === 'PROLONGATION' && v.jours)) {
    extensionDays += o.jours!;
    steps.push(`Prolongation ${o.numero} : + ${o.jours} ${UNIT_LABEL[unit]}`);
  }
  for (const a of input.avenants) {
    if (!a.joursDelta) continue;
    if (a.status === 'APPROUVE') {
      extensionDays += a.joursDelta;
      steps.push(
        `Avenant ${a.numero} approuvé : + ${a.joursDelta} ${UNIT_LABEL[unit]}`,
      );
    } else {
      warnings.push(
        `Avenant ${a.numero} (${a.joursDelta} jours) non approuvé : non pris en compte.`,
      );
    }
  }
  if (extensionDays) end = addDays(end, extensionDays, unit, opts.holidays);

  steps.push(`Date de fin contractuelle : ${formatFr(end)}`);
  warnings.push(
    'Convention : le jour de l’ordre de service de démarrage est exclu du décompte ; à vérifier selon le CCAG et le marché.',
  );

  return {
    calculation: calc({ date: isoDay(end) }),
    missing,
    endDate: end,
    startDate: toDay(start.date),
    suspendedDays,
    extensionDays,
    suspensionOngoing,
  };
}

/** Days of delay between the contractual end and completion (or a date). */
export function computeDelay(
  endDate: Date,
  completion: Date | null,
  asOf: Date,
): { days: number; provisional: boolean; reference: Date } {
  const reference = completion ?? asOf;
  return {
    days: Math.max(0, diffCalendarDays(endDate, reference)),
    provisional: !completion,
    reference,
  };
}

export interface PenaltyInput {
  delayDays: number;
  montantContrat?: number | null;
  avenantsApprouvesMontant: number;
  tauxJournalier?: number | null;
  base?: string | null;
  plafond?: number | null;
  source?: string | null;
  delayProvisional: boolean;
}

/** Delay penalty from the contract's own parameters (BF14, art. 171). */
export function computePenalty(
  input: PenaltyInput,
  opts: EngineOptions,
): { calculation: Calculation; missing: string[] } {
  const missing: string[] = [];
  if (!input.montantContrat) missing.push('Montant du marché');
  if (!input.tauxJournalier) {
    missing.push(
      'Taux de pénalité journalier prévu par le cahier des charges (CCAP / marché)',
    );
  }
  if (!input.source) {
    missing.push('Référence de la clause de pénalités du marché');
  }

  const steps: string[] = [];
  const warnings: string[] = [
    'Calcul d’aide à la décision : il ne vaut ni décision d’appliquer les pénalités ni retenue sur paiement. Validation par le service habilité requise.',
    'Vérifier les causes d’exonération, les retards non imputables au titulaire et les suspensions justifiées avant toute application.',
  ];
  if (input.delayProvisional) {
    warnings.push(
      'Aucune réception n’est enregistrée : le retard est mesuré à la date du jour et reste provisoire.',
    );
  }

  const montantDefinitif =
    (input.montantContrat ?? 0) + input.avenantsApprouvesMontant;
  const baseAmount =
    input.base === 'MONTANT_ACTUALISE'
      ? montantDefinitif
      : (input.montantContrat ?? 0);
  const ceilingRate = input.plafond ?? PENALTY_CEILING_RULE.rate;
  const ceilingFromContract = input.plafond != null;

  const calculation: Calculation = {
    ruleCode: 'PENALITE_RETARD',
    ruleVersion: '1',
    label: 'Pénalités de retard (clauses du marché)',
    category: 'CONTRACTUEL',
    source: {
      text: input.source || 'Clause de pénalités du marché (à renseigner)',
      article: 'Art. 171 du décret n° 2014-1039 (plafond) et clauses du marché',
      version: 'Selon le marché',
      kind: 'CONTRACTUEL',
    },
    validation: validationOf('PENALITE_RETARD', '1', opts),
    inputs: {
      joursDeRetard: input.delayDays,
      montantContrat: input.montantContrat ?? null,
      avenantsApprouves: input.avenantsApprouvesMontant,
      base: input.base || 'MONTANT_CONTRAT',
      tauxJournalier: input.tauxJournalier ?? null,
      plafond: ceilingRate,
      plafondSource: ceilingFromContract
        ? 'Cahier des charges du marché'
        : `${PENALTY_CEILING_RULE.source.article} (à défaut de dérogation)`,
    },
    steps,
    result: { amount: null, days: input.delayDays },
    warnings,
  };

  if (missing.length) return { calculation, missing };

  if (input.delayDays <= 0) {
    steps.push('Aucun jour de retard : aucune pénalité de retard calculée.');
    calculation.result.amount = 0;
    return { calculation, missing };
  }

  const raw = baseAmount * input.tauxJournalier! * input.delayDays;
  const ceiling = montantDefinitif * ceilingRate;
  const amount = Math.round(Math.min(raw, ceiling) * 1000) / 1000;

  steps.push(
    `Base : ${formatAmount(baseAmount)} (${input.base === 'MONTANT_ACTUALISE' ? 'montant actualisé avec avenants approuvés' : 'montant du marché'})`,
    `${formatAmount(baseAmount)} × ${input.tauxJournalier} × ${input.delayDays} jours = ${formatAmount(Math.round(raw * 1000) / 1000)}`,
    `Plafond : ${(ceilingRate * 100).toLocaleString('fr-FR')} % × ${formatAmount(montantDefinitif)} = ${formatAmount(Math.round(ceiling * 1000) / 1000)} (${ceilingFromContract ? 'cahier des charges' : 'art. 171, à défaut de dérogation'})`,
    `Montant indicatif : ${formatAmount(amount)}${raw > ceiling ? ' (plafond atteint)' : ''}`,
  );
  if (!ceilingFromContract) {
    warnings.push(PENALTY_CEILING_RULE.wording);
  }
  if (input.avenantsApprouvesMontant) {
    warnings.push(
      'Le « montant définitif » est estimé par le montant du marché augmenté des avenants approuvés ; il doit être confirmé au règlement définitif.',
    );
  }
  calculation.result.amount = amount;
  return { calculation, missing };
}

/** Article 50 thresholds as a Calculation (wraps the existing tool). */
export function computeArticle50(
  nature: Nature,
  secteurTic: boolean,
  montantTTC: number,
  opts: EngineOptions,
): Calculation {
  const r = checkArticle50({ nature, secteurTic, montantTTC });
  return {
    ruleCode: 'SEUILS_ART_50',
    ruleVersion: '2014',
    label: 'Éligibilité à la procédure simplifiée (article 50)',
    category: 'REGLEMENTAIRE',
    source: {
      text: r.source.text,
      article: r.source.article,
      version: r.source.version,
      kind: 'REGLEMENTAIRE',
    },
    validation: validationOf('SEUILS_ART_50', '2014', opts),
    inputs: { nature, secteurTic, montantTTC, categorie: r.category.label },
    steps: [r.calculation, r.explanation],
    result: { value: r.result, amount: montantTTC },
    warnings: r.warnings,
  };
}
