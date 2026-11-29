import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import { DatabaseService } from '../../../database/database.service';
import { ChunkService } from '../../../documents/chunk/chunk.service';
import {
  extractAmounts,
  extractArticles,
  extractDates,
} from '../../orchestrator/intent-router';
import { isoDay } from '../rules/calendar';

/**
 * Document Intelligence agent: deterministic extraction (dates, amounts,
 * references, articles, contractual clauses), version comparison by article
 * and offer arithmetic checks. Works on the text already extracted by the
 * documents pipeline (PDF, DOCX, TXT, MD). No OCR, no model call.
 */

const CLAUSE_KEYWORDS: Record<string, RegExp> = {
  PENALITES: /p[ée]nalit[ée]s?|غرام|خطايا/i,
  DELAI_EXECUTION: /d[ée]lai d['’]ex[ée]cution|مدة الإنجاز|آجال التنفيذ/i,
  GARANTIES: /cautionnement|retenue de garantie|caution|ضمان|كفالة/i,
  PAIEMENT: /paiement|d[ée]compte|mandatement|acompte|خلاص|الدفع|كشف/i,
  RECEPTION: /r[ée]ception (provisoire|d[ée]finitive)|الاستلام/i,
  RESILIATION: /r[ée]siliation|فسخ/i,
  REVISION_PRIX: /r[ée]vision des prix|actualisation|مراجعة الأسعار/i,
  AVANCE: /avance|تسبقة/i,
};

const REFERENCE =
  /\b(?:n[°ºo]\.?\s*|AO\s*n?[°º]?\s*|CS\s*n?[°º]?\s*)?(\d{1,4}\s*[/-]\s*(?:19|20)\d{2})\b|\b((?:19|20)\d{2}-\d{1,4})\b/gi;

export interface Extraction {
  dates: string[];
  amounts: number[];
  references: string[];
  articles: string[];
  clauses: { type: string; excerpt: string }[];
  parties: string[];
  warnings: string[];
}

export interface OfferLine {
  designation?: string;
  quantite: number;
  prixUnitaire: number;
  totalDeclare?: number | null;
}

export interface OfferInput {
  soumissionnaire: string;
  montantDeclare: number;
  lignes?: OfferLine[];
}

@Injectable()
export class DocumentIntelligenceAgent {
  constructor(
    private readonly db: DatabaseService,
    private readonly chunks: ChunkService,
  ) {}

  extract(text: string): Extraction {
    const clean = (text || '').replace(/\s+/g, ' ');
    const sentences = clean.split(/(?<=[.;:!?؟])\s+/);
    const clauses: Extraction['clauses'] = [];
    for (const [type, re] of Object.entries(CLAUSE_KEYWORDS)) {
      const found = sentences.filter((s) => re.test(s)).slice(0, 3);
      for (const s of found) clauses.push({ type, excerpt: s.slice(0, 400) });
    }
    const references = new Set<string>();
    for (const m of clean.matchAll(REFERENCE)) {
      references.add((m[1] || m[2]).replace(/\s+/g, ''));
    }
    // Parties: lines naming the contracting parties, when written explicitly.
    const parties = [
      ...clean.matchAll(
        /(?:titulaire du march[ée]|soumissionnaire|entreprise|soci[ée]t[ée])\s*:?\s*([A-Z][A-Za-z0-9&' .-]{2,60})/g,
      ),
    ]
      .map((m) => m[1].trim())
      .slice(0, 5);

    return {
      dates: [...new Set(extractDates(clean).map((d) => isoDay(d)!))],
      amounts: [...new Set(extractAmounts(clean))],
      references: [...references].slice(0, 30),
      articles: extractArticles(clean),
      clauses,
      parties: [...new Set(parties)],
      warnings: [
        'Extraction automatique par motifs : chaque valeur doit être vérifiée sur la pièce originale avant d’être saisie dans le suivi.',
      ],
    };
  }

  async extractFromDocument(documentId: number) {
    const doc = await this.db.document.findUnique({
      where: { id: documentId },
      select: { id: true, name: true, title: true, content: true },
    });
    if (!doc) throw new NotFoundException('Document introuvable.');
    return {
      document: { id: doc.id, name: doc.name, title: doc.title },
      ...this.extract(doc.content),
    };
  }

  /** Compare two texts article by article (added, removed, modified). */
  compareTexts(a: string, b: string) {
    const index = (text: string) => {
      const map = new Map<string, string>();
      for (const c of this.chunks.splitDocument(text, 4000, 0)) {
        const key = (c.article || 'Préambule').replace(/\s*\(.*$/, '');
        map.set(key, (map.get(key) ?? '') + ' ' + c.content);
      }
      return map;
    };
    const hash = (s: string) =>
      createHash('sha1')
        .update(s.replace(/\s+/g, ' ').trim().toLowerCase())
        .digest('hex');
    const A = index(a);
    const B = index(b);
    const added = [...B.keys()].filter((k) => !A.has(k));
    const removed = [...A.keys()].filter((k) => !B.has(k));
    const modified = [...A.keys()]
      .filter((k) => B.has(k) && hash(A.get(k)!) !== hash(B.get(k)!))
      .map((k) => ({
        article: k,
        before: A.get(k)!.trim().slice(0, 500),
        after: B.get(k)!.trim().slice(0, 500),
      }));
    return {
      added,
      removed,
      modified,
      unchanged: [...A.keys()].filter(
        (k) => B.has(k) && hash(A.get(k)!) === hash(B.get(k)!),
      ).length,
      warnings: [
        'Comparaison par article détecté dans le texte : un article renuméroté apparaît comme supprimé puis ajouté.',
      ],
    };
  }

  async compareDocuments(aId: number, bId: number) {
    const [a, b] = await Promise.all(
      [aId, bId].map((id) =>
        this.db.document.findUnique({
          where: { id },
          select: { id: true, title: true, name: true, content: true },
        }),
      ),
    );
    if (!a || !b) throw new NotFoundException('Document introuvable.');
    return {
      before: { id: a.id, title: a.title || a.name },
      after: { id: b.id, title: b.title || b.name },
      ...this.compareTexts(a.content, b.content),
    };
  }

  /**
   * Arithmetic checks of financial offers (cahier §VIII): recomputed line
   * totals, corrected amounts, gaps to the estimate. Indicative order only:
   * it is not an evaluation, an elimination or an award.
   */
  compareOffers(offers: OfferInput[], estimation?: number | null) {
    if (!Array.isArray(offers) || offers.length === 0) {
      throw new BadRequestException('Aucune offre à comparer.');
    }
    const rows = offers.map((o) => {
      if (!o?.soumissionnaire || !Number.isFinite(Number(o.montantDeclare))) {
        throw new BadRequestException(
          'Chaque offre doit indiquer un soumissionnaire et un montant déclaré.',
        );
      }
      const anomalies: string[] = [];
      let recalcule: number | null = null;
      if (o.lignes?.length) {
        recalcule = 0;
        o.lignes.forEach((l, i) => {
          const total = Math.round(l.quantite * l.prixUnitaire * 1000) / 1000;
          recalcule! += total;
          if (
            l.totalDeclare != null &&
            Math.abs(total - l.totalDeclare) > 0.001
          ) {
            anomalies.push(
              `Ligne ${i + 1}${l.designation ? ` (${l.designation})` : ''} : ${l.quantite} × ${l.prixUnitaire} = ${total}, déclaré ${l.totalDeclare}`,
            );
          }
        });
        recalcule = Math.round(recalcule * 1000) / 1000;
        if (Math.abs(recalcule - o.montantDeclare) > 0.001) {
          anomalies.push(
            `Total recalculé ${recalcule} différent du montant déclaré ${o.montantDeclare}`,
          );
        }
      }
      const montantRetenu = recalcule ?? Number(o.montantDeclare);
      return {
        soumissionnaire: o.soumissionnaire,
        montantDeclare: Number(o.montantDeclare),
        montantRecalcule: recalcule,
        montantRetenuPourComparaison: montantRetenu,
        ecartEstimation:
          estimation && estimation > 0
            ? Math.round(((montantRetenu - estimation) / estimation) * 10000) /
              100
            : null,
        anomalies,
      };
    });
    const mean =
      rows.reduce((s, r) => s + r.montantRetenuPourComparaison, 0) /
      rows.length;
    const ranked = [...rows]
      .sort(
        (a, b) =>
          a.montantRetenuPourComparaison - b.montantRetenuPourComparaison,
      )
      .map((r, i) => ({
        ...r,
        rangIndicatif: i + 1,
        ecartMoyenne:
          Math.round(((r.montantRetenuPourComparaison - mean) / mean) * 10000) /
          100,
      }));
    return {
      offres: ranked,
      moyenne: Math.round(mean * 1000) / 1000,
      warnings: [
        'Classement arithmétique indicatif sur le seul critère du prix : il ne remplace ni la méthodologie d’évaluation publiée dans le cahier des charges, ni l’appréciation de la commission.',
        'Les erreurs de calcul et les écarts importants sont signalés sans conclure : la commission apprécie notamment le caractère anormalement bas d’une offre.',
        'Projet à valider : aucune offre n’est éliminée et aucun attributaire n’est désigné par Majed.',
      ],
    };
  }
}
