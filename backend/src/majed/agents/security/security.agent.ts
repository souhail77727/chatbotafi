import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service';
import type { AuthUser } from '../../../auth/auth.decorators';
import { Capability, canDecide, hasCapability } from './permissions';

/**
 * Security and Audit agent: every permission decision of Majed goes through
 * here (backend only) and every sensitive operation or refusal is journaled.
 */
@Injectable()
export class SecurityAgent {
  private readonly logger = new Logger(SecurityAgent.name);

  constructor(private readonly db: DatabaseService) {}

  can(user: AuthUser, capability: Capability): boolean {
    return hasCapability(user.role, capability);
  }

  /** Throws (and logs the refusal) when the capability is missing. */
  async require(
    user: AuthUser,
    capability: Capability,
    resource?: string,
    resourceId?: string | number,
  ) {
    if (this.can(user, capability)) return;
    await this.log(user, `DENIED:${capability}`, 'DENIED', {
      resource,
      resourceId,
    });
    throw new ForbiddenException(
      'Vous n’avez pas les droits nécessaires pour cette opération.',
    );
  }

  /** Prisma filter restricting contracts to the user's scope. */
  marcheScope(user: AuthUser): Record<string, unknown> {
    if (this.can(user, 'MARCHES_READ_ALL')) return {};
    if (!this.can(user, 'MARCHES_READ')) return { id: -1 };
    const or: Record<string, unknown>[] = [
      { access: { some: { userId: user.id } } },
    ];
    if (user.direction) or.push({ direction: user.direction });
    return { OR: or };
  }

  async assertMarcheAccess(user: AuthUser, marcheId: number) {
    const found = await this.db.marche.findFirst({
      where: { AND: [{ id: marcheId }, this.marcheScope(user)] },
      select: { id: true },
    });
    if (found) return;
    const exists = await this.db.marche.findUnique({
      where: { id: marcheId },
      select: { id: true },
    });
    if (!exists) throw new NotFoundException('Marché introuvable.');
    await this.log(user, 'DENIED:MARCHE_ACCESS', 'DENIED', {
      resource: 'Marche',
      resourceId: marcheId,
    });
    throw new ForbiddenException(
      'Ce marché ne fait pas partie de votre périmètre.',
    );
  }

  canDecide(user: AuthUser, type: string) {
    return canDecide(user.role, type);
  }

  async log(
    user: AuthUser | null,
    action: string,
    outcome: 'ALLOWED' | 'DENIED' | 'ERROR',
    details: Record<string, unknown> = {},
  ) {
    try {
      const { resource, resourceId, ...rest } = details;
      await this.db.auditLog.create({
        data: {
          userId: user?.id ?? null,
          action: action.slice(0, 120),
          resource: resource ? String(resource) : null,
          resourceId: resourceId != null ? String(resourceId) : null,
          outcome,
          details: rest as any,
        },
      });
    } catch (error: any) {
      // Journaling must never break the user's request.
      this.logger.error(`Audit log failed: ${error?.message}`);
    }
  }

  listLogs(options: { take?: number; outcome?: string; action?: string }) {
    return this.db.auditLog.findMany({
      where: {
        ...(options.outcome ? { outcome: options.outcome } : {}),
        ...(options.action ? { action: { contains: options.action } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: Math.min(options.take ?? 100, 500),
      include: { user: { select: { id: true, name: true, email: true } } },
    });
  }
}
