import { Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service';
import {
  DocumentsService,
  RetrievedChunk,
} from '../../../documents/documents.service';
import { AiService, ContextSource } from '../../../ai/ai.service';
import {
  LEGAL_STATUSES,
  SOURCE_TYPES,
} from '../../../documents/document-metadata';
import type {
  AgentTraceStep,
  AnswerSource,
  Domain,
  Language,
} from '../../contracts/agent.types';
import { extractArticles } from '../../orchestrator/intent-router';

export const NO_SOURCE_ANSWER = {
  fr: "Cette information ne figure pas dans la base documentaire de l'AFI disponible pour l'assistant. Je ne peux donc pas vous donner de réponse sourcée. Reformulez votre question, ou adressez-vous au service des marchés ou à l'administrateur juridique de l'AFI.",
  ar: 'هذه المعلومة غير موجودة في القاعدة الوثائقية المتاحة للمساعد بالوكالة العقارية الصناعية، لذلك لا يمكنني تقديم إجابة موثّقة. يرجى إعادة صياغة السؤال أو التوجه إلى مصلحة الصفقات أو المسؤول القانوني بالوكالة.',
};

const DOMAIN_SCOPE: Record<Domain, string | null> = {
  PASSATION: 'Passation des marchés',
  EXECUTION: 'Suivi de l’exécution',
  DIRECTION: 'Direction Générale',
  GENERAL: null,
};

const EXCLUDED_STATUSES = ['ABROGE', 'REMPLACE'];

export class RetrievalUnavailableError extends Error {}

export interface LegalAnswer {
  status: 'OK' | 'NO_SOURCE';
  answer: string;
  sources: AnswerSource[];
  warnings: string[];
  /** true when the LLM was unavailable and passages are returned alone */
  degraded: boolean;
}

/**
 * Legal RAG agent: hybrid retrieval (Qdrant vectors + lexical lookup of the
 * articles cited in the question), status filtering, contradiction
 * detection, then grounded generation. The only Majed agent that calls the
 * LLM, and never without retrieved passages.
 */
@Injectable()
export class LegalRagAgent {
  private readonly logger = new Logger(LegalRagAgent.name);

  constructor(
    private readonly documents: DocumentsService,
    private readonly db: DatabaseService,
    private readonly ai: AiService,
  ) {}

  /** Exact passages of one article (lexical), e.g. to cite a rule's basis. */
  async passagesForArticle(
    article: string,
    limit = 3,
  ): Promise<RetrievedChunk[]> {
    const number = article.match(/\d+/)?.[0];
    if (!number) return [];
    const chunks = await this.db.chunk.findMany({
      where: {
        OR: [
          { article: `Art. ${number}` },
          { article: { startsWith: `Art. ${number} ` } },
          { article: { startsWith: `الفصل ${number}` } },
        ],
        document: {
          status: 'Ready',
          legalStatus: { notIn: EXCLUDED_STATUSES },
        },
      },
      include: { document: true },
      orderBy: [{ documentId: 'asc' }, { chunkIndex: 'asc' }],
      take: limit,
    });
    return chunks.map((chunk) => this.toRetrieved(chunk, 1));
  }

  /** Hybrid retrieval with status filter and domain preference. */
  async retrieve(
    question: string,
    domain: Domain,
    trace?: AgentTraceStep[],
  ): Promise<{ chunks: RetrievedChunk[]; warnings: string[] }> {
    const warnings: string[] = [];
    const lexical: RetrievedChunk[] = [];
    for (const article of extractArticles(question).slice(0, 3)) {
      lexical.push(...(await this.passagesForArticle(article, 2)));
    }

    let semantic: RetrievedChunk[] = [];
    const start = Date.now();
    try {
      semantic = (await this.documents.searchDocuments(question)).results;
      trace?.push({
        agent: 'LegalRag',
        action: 'semantic_search',
        ok: true,
        ms: Date.now() - start,
        detail: `${semantic.length} passages`,
      });
    } catch (error: any) {
      trace?.push({
        agent: 'LegalRag',
        action: 'semantic_search',
        ok: false,
        ms: Date.now() - start,
        detail: String(error?.message).slice(0, 200),
      });
      this.logger.error(`Semantic retrieval failed: ${error?.message}`);
      if (lexical.length === 0) {
        throw new RetrievalUnavailableError(error?.message);
      }
      warnings.push(
        'La recherche sémantique est indisponible : seuls les articles cités explicitement ont été retrouvés.',
      );
    }
    if (lexical.length) {
      trace?.push({
        agent: 'LegalRag',
        action: 'lexical_search',
        ok: true,
        ms: 0,
        detail: `${lexical.length} passages (articles cités)`,
      });
    }

    const excluded = semantic.filter((c) =>
      EXCLUDED_STATUSES.includes(c.legalStatus),
    );
    if (excluded.length) {
      warnings.push(
        `${excluded.length} passage(s) d’un texte abrogé ou remplacé ont été écartés.`,
      );
    }
    const scope = DOMAIN_SCOPE[domain];
    const seen = new Set<number>();
    const merged = [
      ...lexical.map((c) => ({ c, s: 2 })),
      ...semantic
        .filter((c) => !EXCLUDED_STATUSES.includes(c.legalStatus))
        .map((c) => ({
          c,
          s: c.score + (scope && c.product === scope ? 0.05 : 0),
        })),
    ]
      .sort((a, b) => b.s - a.s)
      .map((x) => x.c)
      .filter((c) =>
        seen.has(c.chunkId) ? false : (seen.add(c.chunkId), true),
      )
      .slice(0, 8);

    // Same article found in two different texts: initial and amending text.
    const byArticle = new Map<string, Set<string>>();
    for (const c of merged) {
      if (!c.article) continue;
      const key = c.article.replace(/\s*\(.*$/, '');
      if (!byArticle.has(key)) byArticle.set(key, new Set());
      byArticle.get(key)!.add(c.title);
    }
    for (const [article, titles] of byArticle) {
      if (titles.size > 1) {
        warnings.push(
          `${article} figure dans plusieurs textes (${[...titles].join(' ; ')}) : vérifier la rédaction applicable dans la version consolidée.`,
        );
      }
    }
    return { chunks: merged, warnings };
  }

  toSources(
    chunks: RetrievedChunk[],
    lexicalIds = new Set<number>(),
  ): AnswerSource[] {
    return chunks.map((r, i) => ({
      key: `S${i + 1}`,
      chunkId: r.chunkId,
      documentId: r.documentId,
      document: r.document,
      title: r.title,
      article: r.article,
      content: r.content,
      score: Math.round(r.score * 1000) / 1000,
      sourceType: r.sourceType,
      sourceTypeLabel: r.sourceTypeLabel,
      legalStatus: r.legalStatus,
      legalStatusLabel: r.legalStatusLabel,
      reference: r.reference,
      version: r.version,
      sourceUrl: r.sourceUrl,
      validated: r.validated,
      retrieval:
        lexicalIds.has(r.chunkId) || r.score >= 1 ? 'lexical' : 'semantic',
    }));
  }

  /** Full legal answer: retrieval then grounded generation. */
  async answer(
    question: string,
    language: Language,
    templateLanguage: 'fr' | 'ar',
    domain: Domain,
    history: { question: string; answer: string }[],
    trace?: AgentTraceStep[],
  ): Promise<LegalAnswer> {
    const { chunks, warnings } = await this.retrieve(question, domain, trace);

    if (chunks.length === 0) {
      return {
        status: 'NO_SOURCE',
        answer: NO_SOURCE_ANSWER[templateLanguage],
        sources: [],
        warnings,
        degraded: false,
      };
    }

    const sources = this.toSources(chunks);
    const start = Date.now();
    try {
      const answer = await this.ai.generateAnswer(
        question,
        sources as ContextSource[],
        history,
        language,
      );
      trace?.push({
        agent: 'LegalRag',
        action: 'llm_generation',
        ok: true,
        ms: Date.now() - start,
      });
      return { status: 'OK', answer, sources, warnings, degraded: false };
    } catch (error: any) {
      trace?.push({
        agent: 'LegalRag',
        action: 'llm_generation',
        ok: false,
        ms: Date.now() - start,
        detail: String(error?.message).slice(0, 200),
      });
      // Degraded mode: the passages are still sourced and useful; no text is
      // generated, and the user is told so.
      const intro =
        templateLanguage === 'ar'
          ? 'خدمة صياغة الإجابات غير متاحة حاليًا. فيما يلي المقاطع الأكثر صلة التي تم العثور عليها في القاعدة الوثائقية، دون صياغة أو تأويل:'
          : 'Le service de rédaction des réponses est momentanément indisponible. Voici, sans reformulation ni interprétation, les passages les plus pertinents retrouvés dans la base documentaire :';
      const list = sources
        .slice(0, 3)
        .map(
          (s) =>
            `- [${s.key}] ${s.title}${s.article ? ` — ${s.article}` : ''} : « ${s.content.slice(0, 400)}${s.content.length > 400 ? '…' : ''} »`,
        )
        .join('\n');
      return {
        status: 'OK',
        answer: `${intro}\n\n${list}`,
        sources,
        warnings: [
          ...warnings,
          'Réponse en mode dégradé : le modèle de génération n’a pas répondu (service indisponible ou crédits épuisés).',
        ],
        degraded: true,
      };
    }
  }

  private toRetrieved(chunk: any, score: number): RetrievedChunk {
    const d = chunk.document;
    return {
      chunkId: chunk.id,
      documentId: d.id,
      document: d.name,
      title: d.title || d.name,
      article: chunk.article,
      content: chunk.content,
      score,
      sourceType: d.sourceType,
      sourceTypeLabel:
        SOURCE_TYPES[d.sourceType as keyof typeof SOURCE_TYPES] ?? d.sourceType,
      legalStatus: d.legalStatus,
      legalStatusLabel:
        LEGAL_STATUSES[d.legalStatus as keyof typeof LEGAL_STATUSES] ??
        d.legalStatus,
      reference: d.reference,
      version: d.version,
      issuer: d.issuer,
      publishedAt: d.publishedAt,
      sourceUrl: d.sourceUrl,
      validated: d.validated,
      product: d.product,
    };
  }
}
