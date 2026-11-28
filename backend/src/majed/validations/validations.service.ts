import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import type { AuthUser } from '../../auth/auth.decorators';
import { SecurityAgent } from '../agents/security/security.agent';
import { DECISION_ROLES } from '../agents/security/permissions';

export const VALIDATION_TYPES = Object.keys(DECISION_ROLES);

const DRAFT_NOTICE =
  'PROJET À VALIDER — préparé avec l’assistance de Majed. Ce document n’a aucune valeur de décision tant qu’il n’est pas validé et signé par l’autorité habilitée.';

/**
 * Human validation of reserved acts (BF18, cahier §XI). Majed and any user
 * may prepare a request; only a person whose role is authorised for that type
 * can decide it, and the decision is only recorded: no notification, payment
 * or signature is triggered by the application.
 */
@Injectable()
export class ValidationsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly security: SecurityAgent,
  ) {}

  async create(
    user: AuthUser,
    body: {
      type?: string;
      title?: string;
      draft?: string;
      marcheId?: number;
      payload?: unknown;
    },
  ) {
    await this.security.require(
      user,
      'VALIDATION_REQUEST',
      'ValidationRequest',
    );
    const type = String(body?.type || '').toUpperCase();
    if (!VALIDATION_TYPES.includes(type)) {
      throw new BadRequestException(
        `Type invalide (${VALIDATION_TYPES.join(', ')}).`,
      );
    }
    if (!body.title?.trim()) throw new BadRequestException('Intitulé requis.');
    const marcheId = body.marcheId ? Number(body.marcheId) : null;
    if (marcheId) await this.security.assertMarcheAccess(user, marcheId);
    const draft = `${DRAFT_NOTICE}\n\n${(body.draft || '').slice(0, 20_000)}`;
    const req = await this.db.validationRequest.create({
      data: {
        type,
        title: body.title.trim().slice(0, 300),
        draft,
        payload: (body.payload ?? null) as any,
        marcheId,
        requestedById: user.id,
      },
    });
    await this.security.log(user, 'VALIDATION_REQUEST_CREATE', 'ALLOWED', {
      resource: 'ValidationRequest',
      resourceId: req.id,
      type,
    });
    return req;
  }

  list(user: AuthUser, status?: string) {
    const decidable = VALIDATION_TYPES.filter((t) =>
      this.security.canDecide(user, t),
    );
    return this.db.validationRequest.findMany({
      where: {
        AND: [
          status ? { status } : {},
          // Own requests, or requests the user is entitled to decide.
          { OR: [{ requestedById: user.id }, { type: { in: decidable } }] },
          {
            OR: [
              { marcheId: null },
              { marche: this.security.marcheScope(user) },
            ],
          },
        ],
      },
      orderBy: { createdAt: 'desc' },
      include: {
        requestedBy: { select: { id: true, name: true } },
        decidedBy: { select: { id: true, name: true } },
        marche: { select: { id: true, reference: true } },
      },
      take: 200,
    });
  }

  async decide(
    user: AuthUser,
    id: number,
    body: { decision?: string; comment?: string },
  ) {
    const req = await this.db.validationRequest.findUnique({ where: { id } });
    if (!req) throw new NotFoundException('Demande introuvable.');
    if (!this.security.canDecide(user, req.type)) {
      await this.security.log(user, 'VALIDATION_DECIDE', 'DENIED', {
        resource: 'ValidationRequest',
        resourceId: id,
        type: req.type,
      });
      throw new ForbiddenException(
        `Seuls les rôles ${DECISION_ROLES[req.type].join(', ')} peuvent statuer sur ce type de demande.`,
      );
    }
    if (req.requestedById === user.id) {
      throw new ForbiddenException(
        'Une demande ne peut pas être validée par son auteur.',
      );
    }
    if (req.status !== 'PENDING')
      throw new BadRequestException('Demande déjà traitée.');
    const decision = String(body?.decision || '').toUpperCase();
    if (!['APPROVED', 'REJECTED'].includes(decision)) {
      throw new BadRequestException(
        'Décision invalide (APPROVED ou REJECTED).',
      );
    }
    const updated = await this.db.validationRequest.update({
      where: { id },
      data: {
        status: decision,
        decidedById: user.id,
        decidedAt: new Date(),
        comment: body.comment?.slice(0, 2000) || null,
      },
    });
    await this.security.log(user, 'VALIDATION_DECIDE', 'ALLOWED', {
      resource: 'ValidationRequest',
      resourceId: id,
      decision,
      note: 'Décision humaine enregistrée ; aucune action externe déclenchée.',
    });
    return updated;
  }
}
