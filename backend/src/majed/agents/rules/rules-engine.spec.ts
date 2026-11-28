import {
  addWorkingDays,
  diffCalendarDays,
  isoDay,
  isWorkingDay,
} from './calendar';
import { DEADLINE_RULES, findRule } from './rule-registry';
import {
  computeArticle50,
  computeDeadline,
  computeDelay,
  computeExecutionEnd,
  computePenalty,
  EngineOptions,
} from './rules-engine';

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const opts = (
  holidays: string[] = [],
  validated: string[] = [],
): EngineOptions => ({
  holidays: new Set(holidays),
  validated: new Map(validated.map((v) => [v, '2026-11-28T00:00:00.000Z'])),
});

describe('Calendar', () => {
  it('skips weekends and recorded holidays', () => {
    expect(isWorkingDay(d('2026-11-28'), new Set())).toBe(false); // Saturday
    expect(isoDay(addWorkingDays(d('2026-11-27'), 1, new Set()))).toBe(
      '2026-11-30',
    );
    expect(
      isoDay(addWorkingDays(d('2026-11-27'), 1, new Set(['2026-11-30']))),
    ).toBe('2026-12-01');
    expect(isoDay(addWorkingDays(d('2026-12-15'), -3, new Set()))).toBe(
      '2026-12-10',
    );
  });

  it('counts calendar days', () => {
    expect(diffCalendarDays(d('2026-01-01'), d('2026-03-01'))).toBe(59);
  });
});

describe('Deadline registry', () => {
  it('gives every rule a source, a version and an explicit unit', () => {
    for (const r of DEADLINE_RULES) {
      expect(r.source.text).toBeTruthy();
      expect(r.version).toBeTruthy();
      expect(['CALENDAIRES', 'OUVRABLES', 'NON_PRECISE']).toContain(r.unit);
    }
  });

  it('art. 58: invitation at least 3 working days before the opening', () => {
    const c = computeDeadline(
      findRule('CONVOCATION_COMMISSION_OUVERTURE')!,
      d('2026-12-15'),
      opts(),
    );
    expect(c.result.date).toBe('2026-12-10');
    expect(c.source.article).toBe('Art. 58');
    expect(c.validation.status).toBe('A_VALIDER');
    expect(c.warnings.join(' ')).toContain('Aucun jour férié');
  });

  it('art. 104: 90 days from final reception and 20 days from the complete file, separately', () => {
    const sub = computeDeadline(
      findRule('REGLEMENT_DEFINITIF_SOUMISSION')!,
      d('2026-09-10'),
      opts(),
    );
    const exam = computeDeadline(
      findRule('REGLEMENT_DEFINITIF_EXAMEN')!,
      d('2026-12-01'),
      opts(),
    );
    expect(sub.result.date).toBe('2026-12-09');
    expect(exam.result.date).toBe('2026-12-21');
    expect(sub.inputs.faitGenerateur).toContain('Réception définitive');
    expect(exam.inputs.faitGenerateur).toContain('toutes les pièces');
    expect(sub.warnings.join(' ')).toContain('ne précise pas');
  });

  it('art. 103: 30 days, 45 days for civil buildings by delegated owner', () => {
    const rule = findRule('MANDATEMENT')!;
    expect(computeDeadline(rule, d('2026-11-02'), opts()).result.date).toBe(
      '2026-12-02',
    );
    expect(
      computeDeadline(rule, d('2026-11-02'), opts(), 'BATIMENTS_CIVILS_MOD')
        .result.date,
    ).toBe('2026-12-17');
  });

  it('art. 53 (2018-416): 30 days before the deadline, 15 in justified urgency', () => {
    const rule = findRule('PUBLICATION_AVIS_AO')!;
    expect(computeDeadline(rule, d('2027-01-31'), opts()).result.date).toBe(
      '2027-01-01',
    );
    expect(
      computeDeadline(rule, d('2027-01-31'), opts(), 'URGENCE').result.date,
    ).toBe('2027-01-16');
  });

  it('never computes a blocked rule (internal 15-day delay without DG note)', () => {
    const c = computeDeadline(
      findRule('RAPPORT_EVALUATION_INTERNE')!,
      d('2026-11-02'),
      opts(),
    );
    expect(c.validation.status).toBe('BLOQUE');
    expect(c.result.date).toBeNull();
    expect(c.warnings[0]).toContain('pas un délai du décret');
  });

  it('shows the AFI validation when the rule version was validated', () => {
    const c = computeDeadline(
      findRule('MANDATEMENT')!,
      d('2026-11-02'),
      opts([], ['MANDATEMENT@2014']),
    );
    expect(c.validation.status).toBe('VALIDE_AFI');
  });
});

describe('Execution end date', () => {
  const base = {
    delaiExecution: 180,
    delaiUnite: 'CALENDAIRES',
    delaiSource: 'CCAP art. 8',
    avenants: [] as any[],
    asOf: d('2026-11-28'),
  };

  it('adds validated suspensions and extensions only', () => {
    const r = computeExecutionEnd(
      {
        ...base,
        ordres: [
          {
            numero: 'OS1',
            type: 'DEMARRAGE',
            date: d('2026-04-15'),
            validated: true,
          },
          {
            numero: 'OS2',
            type: 'ARRET',
            date: d('2026-06-01'),
            validated: true,
          },
          {
            numero: 'OS3',
            type: 'REPRISE',
            date: d('2026-06-21'),
            validated: true,
          },
          {
            numero: 'OS4',
            type: 'PROLONGATION',
            date: d('2026-07-01'),
            jours: 10,
            validated: false,
          },
        ],
        avenants: [
          { numero: 'A1', joursDelta: 15, status: 'APPROUVE' },
          { numero: 'A2', joursDelta: 30, status: 'PROJET' },
        ],
      },
      opts(),
    );
    // 15/04 + 180 = 12/10; + 20 suspension = 01/11; + 15 (approved amendment) = 16/11
    expect(isoDay(r.endDate)).toBe('2026-11-16');
    expect(r.suspendedDays).toBe(20);
    expect(r.extensionDays).toBe(15);
    expect(r.calculation.warnings.join(' ')).toContain('OS4');
    expect(r.calculation.warnings.join(' ')).toContain('A2');
  });

  it('counts an open suspension up to the reference date', () => {
    const r = computeExecutionEnd(
      {
        ...base,
        ordres: [
          {
            numero: 'OS1',
            type: 'DEMARRAGE',
            date: d('2026-04-15'),
            validated: true,
          },
          {
            numero: 'OS2',
            type: 'ARRET',
            date: d('2026-11-18'),
            validated: true,
          },
        ],
      },
      opts(),
    );
    expect(r.suspensionOngoing).toBe(true);
    expect(r.suspendedDays).toBe(10);
  });

  it('asks for missing data instead of guessing', () => {
    const r = computeExecutionEnd(
      {
        ...base,
        delaiUnite: null,
        ordres: [
          {
            numero: 'OS1',
            type: 'DEMARRAGE',
            date: d('2026-04-15'),
            validated: false,
          },
        ],
      },
      opts(),
    );
    expect(r.endDate).toBeNull();
    expect(r.missing.join(' ')).toContain('Unité du délai');
    expect(r.missing.join(' ')).toContain(
      'Ordre de service de démarrage validé',
    );
  });
});

describe('Delay and penalties', () => {
  it('measures the delay at the provisional reception, or provisionally today', () => {
    expect(
      computeDelay(d('2026-11-01'), d('2026-11-11'), d('2026-11-28')),
    ).toMatchObject({ days: 10, provisional: false });
    expect(computeDelay(d('2026-11-01'), null, d('2026-11-28'))).toMatchObject({
      days: 27,
      provisional: true,
    });
    expect(
      computeDelay(d('2026-11-01'), d('2026-10-20'), d('2026-11-28')).days,
    ).toBe(0);
  });

  const penalty = (over: Partial<Parameters<typeof computePenalty>[0]> = {}) =>
    computePenalty(
      {
        delayDays: 27,
        montantContrat: 2_250_000,
        avenantsApprouvesMontant: 0,
        tauxJournalier: 0.001,
        base: 'MONTANT_CONTRAT',
        plafond: null,
        source: 'CCAP art. 12',
        delayProvisional: false,
        ...over,
      },
      opts(),
    );

  it('applies the contract rate', () => {
    expect(penalty().calculation.result.amount).toBe(60_750);
  });

  it('caps at 5 % of the final amount (art. 171) unless the contract derogates', () => {
    const r = penalty({ delayDays: 100 });
    expect(r.calculation.result.amount).toBe(112_500);
    expect(r.calculation.steps.join(' ')).toContain('plafond atteint');
    expect(
      penalty({ delayDays: 100, plafond: 0.1 }).calculation.result.amount,
    ).toBe(225_000);
  });

  it('uses the updated amount when the contract says so', () => {
    expect(
      penalty({ avenantsApprouvesMontant: 250_000, base: 'MONTANT_ACTUALISE' })
        .calculation.result.amount,
    ).toBe(67_500);
  });

  it('never invents a rate: missing contract parameters are requested', () => {
    const r = penalty({ tauxJournalier: null, source: null });
    expect(r.calculation.result.amount).toBeNull();
    expect(r.missing).toHaveLength(2);
  });

  it('a delay does not automatically mean a penalty decision', () => {
    expect(penalty().calculation.warnings.join(' ')).toContain(
      'ne vaut ni décision',
    );
    expect(penalty({ delayDays: 0 }).calculation.result.amount).toBe(0);
  });
});

describe('Article 50 calculation', () => {
  it('wraps the existing deterministic tool with its source', () => {
    const c = computeArticle50('TRAVAUX', false, 350_000, opts());
    expect(c.result.value).toBe('ELIGIBLE');
    expect(c.source.article).toBe('Art. 50');
  });
});
