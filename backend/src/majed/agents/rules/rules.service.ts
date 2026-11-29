import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service';
import type { AuthUser } from '../../../auth/auth.decorators';
import type { Calculation } from '../../contracts/agent.types';
import { toDay, isoDay } from './calendar';
import {
  ALERT_PARAMETERS,
  DEADLINE_RULES,
  PENALTY_CEILING_RULE,
  findRule,
} from './rule-registry';
import {
  computeArticle50,
  computeDeadline,
  computeDelay,
  computeExecutionEnd,
  computePenalty,
  EngineOptions,
  validationOf,
} from './rules-engine';
import type { Nature } from '../../../tools/procedure-simplifiee';

export interface MarcheForRules {
  delaiExecution: number | null;
  delaiUnite: string | null;
  delaiSource: string | null;
  montantContrat: number | null;
  penaliteTauxJournalier: number | null;
  penaliteBase: string | null;
  penalitePlafond: number | null;
  penaliteSource: string | null;
  ordres: {
    numero: string;
    type: string;
    date: Date;
    jours: number | null;
    validated: boolean;
  }[];
  avenants: {
    numero: string;
    joursDelta: number | null;
    montantDelta: number | null;
    status: string;
  }[];
  receptions: { type: string; date: Date }[];
}

/**
 * Rules Engine agent: wraps the pure engine with the data it needs from the
 * database (official holidays, AFI validations of rule versions).
 */
@Injectable()
export class RulesService {
  constructor(private readonly db: DatabaseService) {}

  async options(): Promise<EngineOptions> {
    const [holidays, validations] = await Promise.all([
      this.db.publicHoliday.findMany({ select: { date: true } }),
      this.db.ruleValidation.findMany(),
    ]);
    return {
      holidays: new Set(holidays.map((h) => isoDay(h.date)!)),
      validated: new Map(
        validations.map((v) => [
          `${v.ruleCode}@${v.ruleVersion}`,
          v.validatedAt.toISOString(),
        ]),
      ),
    };
  }

  async listRules() {
    const opts = await this.options();
    return {
      deadlines: DEADLINE_RULES.map((r) => ({
        ...r,
        validation: validationOf(r.code, r.version, opts, r.blocked),
      })),
      contractual: [
        {
          code: 'FIN_EXECUTION_CONTRACTUELLE',
          version: '1',
          label: 'Date de fin contractuelle d’exécution',
          source: 'Art. 83 et pièces du marché (OS, avenants approuvés)',
          validation: validationOf('FIN_EXECUTION_CONTRACTUELLE', '1', opts),
        },
        {
          code: 'PENALITE_RETARD',
          version: '1',
          label: 'Pénalités de retard',
          source:
            'Clauses du marché ; plafond par défaut : art. 171 (5 % du montant définitif)',
          validation: validationOf('PENALITE_RETARD', '1', opts),
        },
        {
          code: 'SEUILS_ART_50',
          version: '2014',
          label: 'Seuils de la procédure simplifiée',
          source: 'Art. 50',
          validation: validationOf('SEUILS_ART_50', '2014', opts),
        },
      ],
      penaltyCeiling: PENALTY_CEILING_RULE,
      alertParameters: ALERT_PARAMETERS,
      holidays: opts.holidays.size,
    };
  }

  async deadline(
    code: string,
    trigger: Date,
    variant?: string,
  ): Promise<Calculation> {
    const rule = findRule(code);
    if (!rule) throw new NotFoundException(`Règle inconnue : ${code}`);
    return computeDeadline(rule, toDay(trigger), await this.options(), variant);
  }

  async article50(nature: Nature, secteurTic: boolean, montantTTC: number) {
    return computeArticle50(
      nature,
      secteurTic,
      montantTTC,
      await this.options(),
    );
  }

  /** End date, delay and penalty of one contract, from its recorded data. */
  async executionSituation(marche: MarcheForRules, asOf: Date) {
    const opts = await this.options();
    const end = computeExecutionEnd(
      {
        delaiExecution: marche.delaiExecution,
        delaiUnite: marche.delaiUnite,
        delaiSource: marche.delaiSource,
        ordres: marche.ordres,
        avenants: marche.avenants,
        asOf,
      },
      opts,
    );
    const provisional = marche.receptions.find((r) => r.type === 'PROVISOIRE');
    const delay = end.endDate
      ? computeDelay(end.endDate, provisional?.date ?? null, asOf)
      : null;
    return { end, delay, opts, provisionalReception: provisional ?? null };
  }

  async penalty(marche: MarcheForRules, asOf: Date) {
    const situation = await this.executionSituation(marche, asOf);
    if (!situation.delay) {
      return { situation, penalty: null, missing: situation.end.missing };
    }
    const avenantsApprouvesMontant = marche.avenants
      .filter((a) => a.status === 'APPROUVE')
      .reduce((s, a) => s + (a.montantDelta ?? 0), 0);
    const p = computePenalty(
      {
        delayDays: situation.delay.days,
        montantContrat: marche.montantContrat,
        avenantsApprouvesMontant,
        tauxJournalier: marche.penaliteTauxJournalier,
        base: marche.penaliteBase,
        plafond: marche.penalitePlafond,
        source: marche.penaliteSource,
        delayProvisional: situation.delay.provisional,
      },
      situation.opts,
    );
    return { situation, penalty: p.calculation, missing: p.missing };
  }

  async validateRule(
    code: string,
    version: string,
    user: AuthUser,
    comment?: string,
  ) {
    const rule = findRule(code);
    const known =
      rule ||
      [
        'FIN_EXECUTION_CONTRACTUELLE',
        'PENALITE_RETARD',
        'SEUILS_ART_50',
      ].includes(code);
    if (!known) throw new NotFoundException(`Règle inconnue : ${code}`);
    if (rule && rule.version !== version) {
      throw new BadRequestException('Version de règle inconnue.');
    }
    if (rule?.blocked) {
      throw new BadRequestException(`Règle bloquée : ${rule.blocked}`);
    }
    return this.db.ruleValidation.upsert({
      where: { ruleCode_ruleVersion: { ruleCode: code, ruleVersion: version } },
      create: {
        ruleCode: code,
        ruleVersion: version,
        validatedById: user.id,
        comment: comment?.slice(0, 1000) || null,
      },
      update: {
        validatedById: user.id,
        comment: comment?.slice(0, 1000) || null,
        validatedAt: new Date(),
      },
    });
  }

  async revokeRule(code: string, version: string) {
    await this.db.ruleValidation.deleteMany({
      where: { ruleCode: code, ruleVersion: version },
    });
    return { ruleCode: code, ruleVersion: version, revoked: true };
  }

  listHolidays() {
    return this.db.publicHoliday.findMany({ orderBy: { date: 'asc' } });
  }

  addHoliday(date: Date, label: string) {
    if (!label?.trim()) throw new BadRequestException('Libellé requis.');
    const day = toDay(date);
    return this.db.publicHoliday.upsert({
      where: { date: day },
      create: { date: day, label: label.trim().slice(0, 200) },
      update: { label: label.trim().slice(0, 200) },
    });
  }

  async removeHoliday(id: number) {
    await this.db.publicHoliday.delete({ where: { id } });
    return { id, deleted: true };
  }
}
