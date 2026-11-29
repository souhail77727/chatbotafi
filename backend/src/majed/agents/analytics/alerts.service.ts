import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service';
import type { AuthUser } from '../../../auth/auth.decorators';
import { SecurityAgent } from '../security/security.agent';
import { AnalyticsAgent } from './analytics.agent';

/**
 * Persisted alerts (cahier §VI: reminder, due, overdue, escalation). Built
 * from the analytics agent's computations; each alert keeps its basis so the
 * user can check it. Refreshing is idempotent (one alert per key) and closes
 * alerts whose condition has disappeared.
 */
@Injectable()
export class AlertsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly analytics: AnalyticsAgent,
    private readonly security: SecurityAgent,
  ) {}

  /** Recompute every contract alert (administrator scope). */
  async refresh(user: AuthUser, now = new Date()) {
    const [risks, deadlines] = await Promise.all([
      this.analytics.risks(user, now),
      this.analytics.deadlines(user, now, 30),
    ]);

    const wanted: {
      key: string;
      type: string;
      severity: string;
      title: string;
      message: string;
      basis: unknown;
      marcheId: number | null;
      dueDate: Date | null;
    }[] = [];

    for (const r of risks.risks) {
      for (const f of r.factors) {
        if (['DONNEES_MANQUANTES', 'AVENANT_EN_ATTENTE'].includes(f.code))
          continue;
        wanted.push({
          key: `${f.code}:${r.id}`,
          type: f.code,
          severity: f.points >= 3 ? 'CRITIQUE' : 'ATTENTION',
          title: `${r.reference} — ${f.code.replace(/_/g, ' ').toLowerCase()}`,
          message: f.detail,
          basis: {
            factor: f,
            scoreMarche: r.score,
            definition: risks.definition,
          },
          marcheId: r.id,
          dueDate: null,
        });
      }
    }
    for (const d of deadlines.items) {
      if (d.daysLeft < 0) continue; // overdue items are covered by risk factors
      wanted.push({
        key: `ECHEANCE:${d.type}:${d.marcheId}:${d.dueDate}`,
        type: `ECHEANCE_${d.type}`,
        severity: d.daysLeft <= 5 ? 'ATTENTION' : 'INFO',
        title: `${d.reference} — ${d.label}`,
        message: `Échéance le ${d.dueDate} (dans ${d.daysLeft} jours). Fondement : ${d.basis}.`,
        basis: d,
        marcheId: d.marcheId,
        dueDate: new Date(d.dueDate),
      });
    }

    const keys = wanted.map((w) => w.key);
    for (const w of wanted) {
      await this.db.alert.upsert({
        where: { key: w.key },
        create: { ...w, basis: w.basis as any },
        update: {
          severity: w.severity,
          title: w.title,
          message: w.message,
          basis: w.basis as any,
          dueDate: w.dueDate,
        },
      });
    }
    // Contract alerts whose condition disappeared are resolved, not deleted.
    const resolved = await this.db.alert.updateMany({
      where: {
        key: { notIn: keys },
        status: { not: 'RESOLVED' },
        marcheId: { not: null },
      },
      data: { status: 'RESOLVED' },
    });
    await this.security.log(user, 'ALERTS_REFRESH', 'ALLOWED', {
      active: wanted.length,
      resolved: resolved.count,
    });
    return { active: wanted.length, resolved: resolved.count };
  }

  list(user: AuthUser, status?: string) {
    const scope = this.security.marcheScope(user);
    const canSeeGlobal = this.security.can(user, 'MONITORING');
    return this.db.alert.findMany({
      where: {
        AND: [
          status ? { status } : { status: { not: 'RESOLVED' } },
          {
            OR: [
              { marche: scope },
              ...(canSeeGlobal ? [{ marcheId: null }] : []),
            ],
          },
        ],
      },
      include: {
        marche: { select: { id: true, reference: true, isDemo: true } },
      },
      orderBy: [{ severity: 'asc' }, { createdAt: 'desc' }],
      take: 300,
    });
  }

  async acknowledge(user: AuthUser, id: number) {
    const alert = await this.db.alert.findUnique({ where: { id } });
    if (!alert) throw new NotFoundException('Alerte introuvable.');
    if (alert.marcheId)
      await this.security.assertMarcheAccess(user, alert.marcheId);
    else await this.security.require(user, 'MONITORING', 'Alert', id);
    await this.security.log(user, 'ALERT_ACK', 'ALLOWED', {
      resource: 'Alert',
      resourceId: id,
    });
    return this.db.alert.update({ where: { id }, data: { status: 'ACK' } });
  }
}
