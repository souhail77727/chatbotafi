import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import { DatabaseService } from '../../../database/database.service';
import type { AuthUser } from '../../../auth/auth.decorators';
import { SecurityAgent } from '../security/security.agent';

/**
 * Monitoring agent (veille ONMP / HAICOP). Fetches the official public pages,
 * keeps a fingerprint of their text and the list of their links, and reports
 * what changed since the previous snapshot. Runs on demand, or every
 * MONITORING_INTERVAL_HOURS when that variable is set; it is not real-time.
 * Collection is never validation: a detected change only raises an alert for
 * the legal administrator.
 */

// Official addresses listed in annex 3.2 of the AFI cahier des charges.
export const DEFAULT_SOURCES = [
  {
    name: 'Portail national de la commande publique (HAICOP / ONMP)',
    url: 'https://www.marchespublics.gov.tn/fr/',
    category: 'PORTAIL',
  },
  {
    name: 'ONMP — Législation',
    url: 'https://www.marchespublics.gov.tn/fr/legislation',
    category: 'LEGISLATION',
  },
  {
    name: 'ONMP — Documentation',
    url: 'https://www.marchespublics.gov.tn/fr/documentation',
    category: 'DOCUMENTATION',
  },
  {
    name: 'ONMP — Guides pour les acheteurs publics',
    url: 'https://www.marchespublics.gov.tn/fr/guides-pour-les-acheteurs-publics',
    category: 'GUIDES',
  },
];

export interface PageDigest {
  hash: string;
  links: { url: string; text: string }[];
  textLength: number;
}

/** Visible text fingerprint and links of an HTML page (pure, testable). */
export function digestHtml(html: string, baseUrl: string): PageDigest {
  const withoutNoise = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  const links: { url: string; text: string }[] = [];
  const seen = new Set<string>();
  for (const m of withoutNoise.matchAll(
    /<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi,
  )) {
    let url: string;
    try {
      url = new URL(m[1].trim(), baseUrl).toString();
    } catch {
      continue;
    }
    if (!/^https?:/.test(url) || seen.has(url)) continue;
    seen.add(url);
    links.push({
      url,
      text: m[2]
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 200),
    });
  }
  const text = withoutNoise
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return {
    hash: createHash('sha256').update(text).digest('hex'),
    links,
    textLength: text.length,
  };
}

export type Fetcher = (
  url: string,
) => Promise<{ status: number; text: string }>;

const defaultFetcher: Fetcher = async (url) => {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Majed-veille/1.0 (AFI, consultation publique)' },
    signal: AbortSignal.timeout(20_000),
    redirect: 'follow',
  });
  return { status: res.status, text: await res.text() };
};

@Injectable()
export class MonitoringAgent implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MonitoringAgent.name);
  private timer?: NodeJS.Timeout;
  fetcher: Fetcher = defaultFetcher;

  constructor(
    private readonly db: DatabaseService,
    private readonly security: SecurityAgent,
    private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    const hours = Number(this.config.get('MONITORING_INTERVAL_HOURS') || 0);
    if (hours > 0) {
      this.timer = setInterval(
        () => this.checkAll(null).catch((e) => this.logger.error(e?.message)),
        hours * 3600_000,
      );
      this.logger.log(`Veille planifiée toutes les ${hours} h`);
    }
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  listSources() {
    return this.db.watchSource.findMany({
      orderBy: { id: 'asc' },
      include: {
        snapshots: { orderBy: { fetchedAt: 'desc' }, take: 1 },
        _count: { select: { snapshots: true } },
      },
    });
  }

  async addDefaultSources(user: AuthUser) {
    for (const s of DEFAULT_SOURCES) {
      await this.db.watchSource.upsert({
        where: { url: s.url },
        create: s,
        update: {},
      });
    }
    await this.security.log(user, 'MONITORING_DEFAULT_SOURCES', 'ALLOWED');
    return this.listSources();
  }

  async addSource(
    user: AuthUser,
    input: { name?: string; url?: string; category?: string },
  ) {
    let url: URL;
    try {
      url = new URL(String(input.url || ''));
    } catch {
      throw new BadRequestException('Adresse invalide.');
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      throw new BadRequestException(
        'Seules les adresses http(s) sont acceptées.',
      );
    }
    if (!input.name?.trim()) throw new BadRequestException('Nom requis.');
    await this.security.log(user, 'MONITORING_ADD_SOURCE', 'ALLOWED', {
      url: url.toString(),
    });
    return this.db.watchSource.create({
      data: {
        name: input.name.trim().slice(0, 200),
        url: url.toString(),
        category: (input.category || 'AUTRE').slice(0, 50),
      },
    });
  }

  async checkSource(sourceId: number) {
    const source = await this.db.watchSource.findUnique({
      where: { id: sourceId },
    });
    if (!source) throw new BadRequestException('Source inconnue.');
    const previous = await this.db.watchSnapshot.findFirst({
      where: { sourceId, status: 'OK' },
      orderBy: { fetchedAt: 'desc' },
    });

    let status = 0;
    let digest: PageDigest | null = null;
    let error: string | null = null;
    try {
      const res = await this.fetcher(source.url);
      status = res.status;
      if (res.status >= 400) error = `HTTP ${res.status}`;
      else digest = digestHtml(res.text, source.url);
    } catch (e: any) {
      // Keep the underlying cause (e.g. CERT_HAS_EXPIRED): TLS errors are
      // reported, never bypassed.
      const cause = e?.cause?.code || e?.cause?.message;
      error = `${String(e?.message || e)}${cause ? ` (${cause})` : ''}`.slice(
        0,
        300,
      );
    }

    if (!digest) {
      const snap = await this.db.watchSnapshot.create({
        data: { sourceId, status: 'ERROR', httpStatus: status || null, error },
      });
      await this.db.watchSource.update({
        where: { id: sourceId },
        data: { lastCheckedAt: new Date() },
      });
      return { source: source.name, ...snap };
    }

    const prevLinks = new Set(
      ((previous?.links as { url: string }[] | null) ?? []).map((l) => l.url),
    );
    const newLinks = previous
      ? digest.links.filter((l) => !prevLinks.has(l.url))
      : [];
    const changed = !!previous && previous.hash !== digest.hash;

    const snap = await this.db.watchSnapshot.create({
      data: {
        sourceId,
        status: 'OK',
        httpStatus: status,
        hash: digest.hash,
        changed,
        links: digest.links as any,
        newLinks: newLinks as any,
      },
    });
    await this.db.watchSource.update({
      where: { id: sourceId },
      data: { lastCheckedAt: new Date(), lastHash: digest.hash },
    });

    if (changed || newLinks.length) {
      await this.db.alert.upsert({
        where: { key: `VEILLE:${sourceId}:${digest.hash.slice(0, 16)}` },
        create: {
          key: `VEILLE:${sourceId}:${digest.hash.slice(0, 16)}`,
          type: 'VEILLE_CHANGEMENT',
          severity: 'INFO',
          title: `Veille — changement détecté : ${source.name}`,
          message: `${newLinks.length} nouveau(x) lien(s) détecté(s) sur ${source.url}. Collecte automatique : à examiner et valider par l’administrateur juridique avant toute intégration.`,
          basis: {
            sourceUrl: source.url,
            newLinks: newLinks.slice(0, 50),
            snapshotId: snap.id,
          } as any,
        },
        update: {},
      });
    }
    return {
      source: source.name,
      id: snap.id,
      status: 'OK',
      firstSnapshot: !previous,
      changed,
      newLinks,
      links: digest.links.length,
    };
  }

  /** Check every active source; user is null for the scheduled run. */
  async checkAll(user: AuthUser | null) {
    const sources = await this.db.watchSource.findMany({
      where: { active: true },
    });
    const results: unknown[] = [];
    for (const s of sources) results.push(await this.checkSource(s.id));
    await this.security.log(user, 'MONITORING_CHECK', 'ALLOWED', {
      sources: sources.length,
    });
    return {
      checkedAt: new Date().toISOString(),
      results,
      summary: results.some((r: any) => r.changed || r.newLinks?.length)
        ? 'Des changements ont été détectés : voir les alertes de veille.'
        : results.length > 0 && results.every((r: any) => r.status === 'ERROR')
          ? 'La vérification a échoué pour toutes les sources : aucune conclusion ne peut être tirée (voir les erreurs).'
          : results.some((r: any) => r.status === 'ERROR')
            ? 'Aucune nouvelle publication détectée sur les sources consultées ; certaines sources sont en erreur.'
            : 'Aucune nouvelle publication détectée.',
    };
  }

  snapshots(sourceId?: number) {
    return this.db.watchSnapshot.findMany({
      where: sourceId ? { sourceId } : {},
      orderBy: { fetchedAt: 'desc' },
      take: 50,
      select: {
        id: true,
        sourceId: true,
        fetchedAt: true,
        status: true,
        httpStatus: true,
        hash: true,
        changed: true,
        newLinks: true,
        error: true,
      },
    });
  }
}
