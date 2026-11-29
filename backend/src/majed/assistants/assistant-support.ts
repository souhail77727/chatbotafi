import { Injectable } from '@nestjs/common';
import {
  AgentContext,
  AgentResult,
  Calculation,
  Domain,
  emptyResult,
  traced,
} from '../contracts/agent.types';
import { LegalRagAgent } from '../agents/legal/legal-rag.agent';
import { fmtAmount, fmtDate, t } from './messages';

const VALIDATION_LABEL = {
  VALIDE_AFI: 'règle validée par l’AFI',
  A_VALIDER: 'règle à valider par l’AFI',
  BLOQUE: 'règle bloquée (source manquante)',
};

/** Helpers shared by the three business assistants. */
@Injectable()
export class AssistantSupport {
  constructor(readonly legal: LegalRagAgent) {}

  /** Legal question answered by the Legal RAG agent within a domain. */
  async legalAnswer(ctx: AgentContext, domain: Domain): Promise<AgentResult> {
    const r = emptyResult(domain, 'LEGAL_QA');
    r.agents.push('LegalRag');
    const answer = await this.legal.answer(
      ctx.question,
      ctx.lang.language,
      ctx.lang.templateLanguage,
      domain,
      ctx.history,
      ctx.trace,
    );
    r.status = answer.status;
    r.answer = answer.answer;
    r.sources = answer.sources;
    r.warnings.push(...answer.warnings);
    return r;
  }

  /** Exact passages of the article a rule is based on (lexical lookup). */
  async sourcesFor(ctx: AgentContext, r: AgentResult, calcs: Calculation[]) {
    const articles = [
      ...new Set(
        calcs
          .map((c) => c.source.article?.match(/Art\.\s*\d+/)?.[0])
          .filter((a): a is string => !!a),
      ),
    ];
    if (!articles.length) return;
    if (!r.agents.includes('LegalRag')) r.agents.push('LegalRag');
    const chunks = await traced(
      ctx,
      'LegalRag',
      'article_lookup',
      async () => {
        const all: Awaited<ReturnType<LegalRagAgent['passagesForArticle']>> =
          [];
        for (const a of articles)
          all.push(...(await this.legal.passagesForArticle(a, 2)));
        return all;
      },
      (x) => `${x.length} passages (${articles.join(', ')})`,
    );
    const offset = r.sources.length;
    r.sources.push(
      ...this.legal.toSources(chunks).map((s, i) => ({
        ...s,
        key: `S${offset + i + 1}`,
      })),
    );
  }

  /** Markdown summary of one calculation (details are in the card). */
  describe(c: Calculation, lang: 'fr' | 'ar'): string {
    const result = c.result.date
      ? fmtDate(c.result.date)
      : c.result.amount != null && c.ruleCode === 'PENALITE_RETARD'
        ? fmtAmount(c.result.amount)
        : (c.result.value ?? '—');
    const head =
      lang === 'ar'
        ? `**${c.label}** : ${result}`
        : `**${c.label}** : ${result}`;
    const src = [c.source.text, c.source.article].filter(Boolean).join(', ');
    return `${head}\n  - Fondement : ${src} (${VALIDATION_LABEL[c.validation.status]})\n${c.steps.map((s) => `  - ${s.replace(/^([+−-])/, '\\$1')}`).join('\n')}`;
  }

  finish(r: AgentResult, ctx: AgentContext, extra: string[] = []) {
    const lang = ctx.lang.templateLanguage;
    const parts = [r.answer, ...extra].filter(Boolean);
    if (r.missing.length) {
      parts.push(
        `${t(lang, 'missingIntro')}\n${r.missing.map((m) => `- ${m}`).join('\n')}`,
      );
      if (r.status === 'OK') r.status = 'NEED_INFO';
    }
    if (r.calculations.length) parts.push(`_${t(lang, 'humanValidation')}_`);
    r.answer = parts.join('\n\n');
    return r;
  }
}
