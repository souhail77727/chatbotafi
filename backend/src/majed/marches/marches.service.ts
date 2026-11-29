import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import type { AuthUser } from '../../auth/auth.decorators';
import { SecurityAgent } from '../agents/security/security.agent';
import { AnalyticsAgent } from '../agents/analytics/analytics.agent';
import { RulesService } from '../agents/rules/rules.service';
import { normalize } from '../orchestrator/language-detector';

/**
 * Procurement data entered by authorised users (or imported). Recording a
 * fact (an order of service, a payment declared by the finance department)
 * is data entry, not a decision: Majed never creates these records itself.
 */

export const NATURES = ['TRAVAUX', 'FOURNITURES', 'SERVICES', 'ETUDES'];
export const PROCEDURES = [
  'APPEL_OFFRES',
  'PROCEDURE_SIMPLIFIEE',
  'CONSULTATION',
  'NEGOCIATION',
  'AUTRE',
];
export const STATUSES = [
  'PROGRAMME',
  'EN_PREPARATION',
  'PUBLIE',
  'EN_EVALUATION',
  'ATTRIBUE',
  'NOTIFIE',
  'EN_EXECUTION',
  'SUSPENDU',
  'RECEPTION_PROVISOIRE',
  'RECEPTION_DEFINITIVE',
  'CLOS',
  'RESILIE',
];
const OS_TYPES = ['DEMARRAGE', 'ARRET', 'REPRISE', 'PROLONGATION', 'AUTRE'];
const GARANTIE_TYPES = [
  'PROVISOIRE',
  'DEFINITIVE',
  'RETENUE_GARANTIE',
  'AVANCE',
];
const GARANTIE_STATUSES = ['ACTIVE', 'MAINLEVEE', 'RESTITUEE', 'EXPIREE'];
const DECOMPTE_STATUSES = ['DEPOSE', 'CONSTATE', 'MANDATE', 'PAYE'];
const AVENANT_STATUSES = ['PROJET', 'APPROUVE', 'REJETE'];

type Body = Record<string, any>;

function str(v: unknown, max = 500): string | null {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
}
function num(v: unknown): number | null {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(String(v).replace(/\s/g, '').replace(',', '.'));
  if (!Number.isFinite(n))
    throw new BadRequestException(`Nombre invalide : ${v}`);
  return n;
}
function int(v: unknown): number | null {
  const n = num(v);
  return n === null ? null : Math.round(n);
}
function date(v: unknown): Date | null {
  if (!v) return null;
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime()))
    throw new BadRequestException(`Date invalide : ${v}`);
  return d;
}
function oneOf(
  v: unknown,
  list: string[],
  fallback: string | null,
  label: string,
) {
  if (v === undefined || v === null || v === '') return fallback;
  const s = String(v).toUpperCase();
  if (!list.includes(s)) {
    throw new BadRequestException(`${label} invalide (${list.join(', ')}).`);
  }
  return s;
}
function requiredDate(v: unknown, label: string): Date {
  const d = date(v);
  if (!d) throw new BadRequestException(`${label} requise.`);
  return d;
}

@Injectable()
export class MarchesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly security: SecurityAgent,
    private readonly analytics: AnalyticsAgent,
    private readonly rules: RulesService,
  ) {}

  marcheData(body: Body, partial = false) {
    const data: Record<string, unknown> = {
      reference: str(body.reference, 100),
      objet: str(body.objet, 1000),
      nature: oneOf(
        body.nature,
        NATURES,
        partial ? undefined! : null,
        'Nature',
      ),
      secteurTic: body.secteurTic === undefined ? undefined : !!body.secteurTic,
      procedure: oneOf(
        body.procedure,
        PROCEDURES,
        partial ? undefined! : 'APPEL_OFFRES',
        'Procédure',
      ),
      status: oneOf(
        body.status,
        STATUSES,
        partial ? undefined! : 'PROGRAMME',
        'Statut',
      ),
      direction: str(body.direction, 100),
      annee: int(body.annee),
      montantEstime: num(body.montantEstime),
      montantContrat: num(body.montantContrat),
      titulaire: str(body.titulaire, 200),
      datePrevueLancement: date(body.datePrevueLancement),
      dateLancement: date(body.dateLancement),
      dateOuverture: date(body.dateOuverture),
      dateNotification: date(body.dateNotification),
      delaiExecution: int(body.delaiExecution),
      delaiUnite: oneOf(
        body.delaiUnite,
        ['CALENDAIRES', 'OUVRABLES'],
        null,
        'Unité du délai',
      ),
      delaiSource: str(body.delaiSource, 300),
      penaliteTauxJournalier: num(body.penaliteTauxJournalier),
      penaliteBase: oneOf(
        body.penaliteBase,
        ['MONTANT_CONTRAT', 'MONTANT_ACTUALISE'],
        null,
        'Base des pénalités',
      ),
      penalitePlafond: num(body.penalitePlafond),
      penaliteSource: str(body.penaliteSource, 300),
      avancementPhysique: num(body.avancementPhysique),
      avancementPrevu: num(body.avancementPrevu),
      confidential:
        body.confidential === undefined ? undefined : !!body.confidential,
      isDemo: body.isDemo === undefined ? undefined : !!body.isDemo,
    };
    if (partial) {
      // Only the fields actually sent are updated.
      for (const k of Object.keys(data)) if (!(k in body)) delete data[k];
    } else {
      if (!data.reference || !data.objet || !data.nature) {
        throw new BadRequestException(
          'Référence, objet et nature sont requis.',
        );
      }
      for (const k of Object.keys(data))
        if (data[k] === undefined) delete data[k];
    }
    for (const p of ['penaliteTauxJournalier', 'penalitePlafond']) {
      const v = data[p] as number | null | undefined;
      if (v != null && (v < 0 || v > 1)) {
        throw new BadRequestException(
          `${p} doit être une fraction entre 0 et 1 (ex. 0,001 pour 1/1000).`,
        );
      }
    }
    for (const p of ['avancementPhysique', 'avancementPrevu']) {
      const v = data[p] as number | null | undefined;
      if (v != null && (v < 0 || v > 100))
        throw new BadRequestException(`${p} doit être entre 0 et 100.`);
    }
    return data;
  }

  list(user: AuthUser, filters: { status?: string; q?: string } = {}) {
    return this.db.marche.findMany({
      where: {
        AND: [
          this.security.marcheScope(user),
          filters.status ? { status: filters.status } : {},
          filters.q
            ? {
                OR: [
                  { reference: { contains: filters.q, mode: 'insensitive' } },
                  { objet: { contains: filters.q, mode: 'insensitive' } },
                ],
              }
            : {},
        ],
      },
      orderBy: { reference: 'asc' },
      include: {
        _count: {
          select: {
            ordres: true,
            decomptes: true,
            garanties: true,
            avenants: true,
          },
        },
      },
    });
  }

  async get(user: AuthUser, id: number, now = new Date()) {
    await this.security.assertMarcheAccess(user, id);
    const [m] = await this.analytics.loadMarches(user, { id });
    if (!m) throw new NotFoundException('Marché introuvable.');
    const opts = await this.rules.options();
    const situation = this.analytics.situation(m, now, opts);
    const risk = this.analytics.riskFactors(m, situation, now);
    const penalty = await this.rules.penalty(m, now);
    return {
      ...m,
      situation,
      risk,
      penalty: penalty.penalty,
      penaltyMissing: penalty.missing,
    };
  }

  async create(user: AuthUser, body: Body) {
    await this.security.require(user, 'MARCHES_WRITE', 'Marche');
    const data = this.marcheData(body) as any;
    if (
      await this.db.marche.findUnique({ where: { reference: data.reference } })
    ) {
      throw new ConflictException(
        'Un marché avec cette référence existe déjà.',
      );
    }
    const m = await this.db.marche.create({
      data: {
        ...data,
        createdById: user.id,
        direction: data.direction ?? user.direction ?? null,
      },
    });
    await this.security.log(user, 'MARCHE_CREATE', 'ALLOWED', {
      resource: 'Marche',
      resourceId: m.id,
    });
    return m;
  }

  async update(user: AuthUser, id: number, body: Body) {
    await this.security.require(user, 'MARCHES_WRITE', 'Marche', id);
    await this.security.assertMarcheAccess(user, id);
    const data = this.marcheData(body, true);
    const m = await this.db.marche.update({ where: { id }, data: data as any });
    await this.security.log(user, 'MARCHE_UPDATE', 'ALLOWED', {
      resource: 'Marche',
      resourceId: id,
      fields: Object.keys(data),
    });
    return m;
  }

  private async writable(user: AuthUser, marcheId: number, finance = false) {
    if (!(
      this.security.can(user, 'MARCHES_WRITE') ||
      (finance && this.security.can(user, 'DECOMPTES_WRITE'))
    )) {
      await this.security.require(user, 'MARCHES_WRITE', 'Marche', marcheId);
    }
    await this.security.assertMarcheAccess(user, marcheId);
  }

  async addChild(user: AuthUser, marcheId: number, kind: string, body: Body) {
    await this.writable(user, marcheId, kind === 'decomptes');
    let created: any;
    switch (kind) {
      case 'ordres-service':
        created = await this.db.ordreService.create({
          data: {
            marcheId,
            numero: str(body.numero, 50) ?? 'OS',
            type: oneOf(body.type, OS_TYPES, null, 'Type d’ordre de service')!,
            date: requiredDate(body.date, 'Date de l’ordre de service'),
            jours: int(body.jours),
            objet: str(body.objet),
            pieceRef: str(body.pieceRef, 200),
            // Validation of the supporting document is a human act.
            validated: !!body.validated,
          },
        });
        break;
      case 'decomptes':
        created = await this.db.decompte.create({
          data: {
            marcheId,
            numero: str(body.numero, 50) ?? 'D',
            type: oneOf(
              body.type,
              ['PROVISOIRE', 'DEFINITIF'],
              'PROVISOIRE',
              'Type de décompte',
            )!,
            montant:
              num(body.montant) ??
              (() => {
                throw new BadRequestException('Montant requis.');
              })(),
            dateDepot: date(body.dateDepot),
            dateConstatation: date(body.dateConstatation),
            dateMandatement: date(body.dateMandatement),
            datePaiement: date(body.datePaiement),
            montantPaye: num(body.montantPaye),
            status: oneOf(
              body.status,
              DECOMPTE_STATUSES,
              'DEPOSE',
              'Statut du décompte',
            )!,
          },
        });
        break;
      case 'garanties':
        created = await this.db.garantie.create({
          data: {
            marcheId,
            type: oneOf(body.type, GARANTIE_TYPES, null, 'Type de garantie')!,
            montant: num(body.montant),
            banque: str(body.banque, 200),
            dateEmission: date(body.dateEmission),
            dateEcheance: date(body.dateEcheance),
            status: oneOf(
              body.status,
              GARANTIE_STATUSES,
              'ACTIVE',
              'Statut de la garantie',
            )!,
          },
        });
        break;
      case 'avenants':
        created = await this.db.avenant.create({
          data: {
            marcheId,
            numero: str(body.numero, 50) ?? 'Avenant',
            objet: str(body.objet, 1000) ?? '',
            montantDelta: num(body.montantDelta),
            joursDelta: int(body.joursDelta),
            status: oneOf(
              body.status,
              AVENANT_STATUSES,
              'PROJET',
              'Statut de l’avenant',
            )!,
            dateSignature: date(body.dateSignature),
          },
        });
        break;
      case 'receptions':
        created = await this.db.reception.create({
          data: {
            marcheId,
            type: oneOf(
              body.type,
              ['PROVISOIRE', 'DEFINITIVE'],
              null,
              'Type de réception',
            )!,
            date: requiredDate(body.date, 'Date de réception'),
            reserves: str(body.reserves, 2000),
            pvRef: str(body.pvRef, 200),
          },
        });
        break;
      default:
        throw new NotFoundException();
    }
    await this.security.log(
      user,
      `MARCHE_ADD_${kind.toUpperCase()}`,
      'ALLOWED',
      {
        resource: 'Marche',
        resourceId: marcheId,
        childId: created.id,
      },
    );
    return created;
  }

  async validateOrdre(user: AuthUser, ordreId: number) {
    const os = await this.db.ordreService.findUnique({
      where: { id: ordreId },
    });
    if (!os) throw new NotFoundException('Ordre de service introuvable.');
    await this.writable(user, os.marcheId);
    await this.security.log(user, 'ORDRE_SERVICE_VALIDATE', 'ALLOWED', {
      resource: 'OrdreService',
      resourceId: ordreId,
    });
    return this.db.ordreService.update({
      where: { id: ordreId },
      data: { validated: true },
    });
  }

  async grantAccess(user: AuthUser, marcheId: number, userId: number) {
    await this.security.require(user, 'MARCHES_READ_ALL', 'Marche', marcheId);
    await this.security.require(user, 'MARCHES_WRITE', 'Marche', marcheId);
    await this.security.log(user, 'MARCHE_GRANT_ACCESS', 'ALLOWED', {
      resource: 'Marche',
      resourceId: marcheId,
      userId,
    });
    return this.db.marcheAccess.upsert({
      where: { userId_marcheId: { userId, marcheId } },
      create: { userId, marcheId },
      update: {},
    });
  }

  /** Bulk import (JSON), e.g. from a tracking sheet converted by AFI. */
  async import(user: AuthUser, items: Body[]) {
    await this.security.require(user, 'MARCHES_READ_ALL', 'Marche');
    await this.security.require(user, 'MARCHES_WRITE', 'Marche');
    if (!Array.isArray(items) || items.length === 0) {
      throw new BadRequestException('Aucun marché à importer.');
    }
    if (items.length > 2000)
      throw new BadRequestException('2000 marchés maximum par import.');
    const report = { created: 0, updated: 0, errors: [] as string[] };
    for (const [i, item] of items.entries()) {
      try {
        const data = this.marcheData(item) as any;
        const existing = await this.db.marche.findUnique({
          where: { reference: data.reference },
        });
        const m = existing
          ? await this.db.marche.update({ where: { id: existing.id }, data })
          : await this.db.marche.create({
              data: { ...data, createdById: user.id },
            });
        existing ? report.updated++ : report.created++;
        if (!existing) {
          for (const kind of [
            'ordres-service',
            'decomptes',
            'garanties',
            'avenants',
            'receptions',
          ]) {
            const key = kind === 'ordres-service' ? 'ordres' : kind;
            for (const child of (item[key] as Body[] | undefined) ?? []) {
              await this.addChild(user, m.id, kind, child);
            }
          }
        }
      } catch (e: any) {
        report.errors.push(
          `Ligne ${i + 1} (${item?.reference ?? '?'}) : ${e?.message}`,
        );
      }
    }
    await this.security.log(user, 'MARCHES_IMPORT', 'ALLOWED', report);
    return report;
  }

  /** Contract referenced in a free-text question, within the user's scope. */
  async findInText(user: AuthUser, text: string) {
    if (!this.security.can(user, 'MARCHES_READ')) return null;
    const q = normalize(text).replace(/\s+/g, '');
    const marches = await this.db.marche.findMany({
      where: this.security.marcheScope(user),
      select: { id: true, reference: true },
    });
    return (
      marches
        .filter((m) => q.includes(normalize(m.reference).replace(/\s+/g, '')))
        .sort((a, b) => b.reference.length - a.reference.length)[0] ?? null
    );
  }
}
