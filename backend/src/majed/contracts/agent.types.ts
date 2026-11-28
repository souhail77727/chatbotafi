import type { AuthUser } from '../../auth/auth.decorators';

/**
 * Shared contracts between the Majed orchestrator, the three business
 * assistants and the technical agents. Agents exchange typed data, never
 * free text, so each step can be tested and traced.
 */

export type Language = 'fr' | 'ar' | 'tn';
export type Script = 'latin' | 'arabic' | 'mixed';

export type Domain = 'PASSATION' | 'EXECUTION' | 'DIRECTION' | 'GENERAL';

export type Intent =
  | 'LEGAL_QA'
  | 'THRESHOLD_CHECK'
  | 'PROCEDURE_DEADLINE'
  | 'DOSSIER_CHECKLIST'
  | 'OFFER_COMPARISON'
  | 'EXECUTION_STATUS'
  | 'PENALTY_CALC'
  | 'PAYMENT_DEADLINE'
  | 'FINAL_SETTLEMENT'
  | 'GUARANTEE_ALERTS'
  | 'PORTFOLIO_LATE'
  | 'PORTFOLIO_RISK'
  | 'PORTFOLIO_FINANCE'
  | 'PORTFOLIO_DEADLINES'
  | 'PORTFOLIO_SUMMARY'
  | 'RESERVED_ACTION'
  | 'CLARIFY';

export type ResultStatus =
  'OK' | 'NEED_INFO' | 'NO_SOURCE' | 'FORBIDDEN' | 'BLOCKED_ACTION' | 'ERROR';

export const ASSISTANT_NAMES: Record<Domain, string> = {
  PASSATION: 'Assistant Passation',
  EXECUTION: "Assistant Suivi d'exécution",
  DIRECTION: 'Assistant Direction Générale',
  GENERAL: 'Majed',
};

export interface LanguageInfo {
  language: Language;
  script: Script;
  /** Language used by deterministic (template) answers: fr or ar. */
  templateLanguage: 'fr' | 'ar';
  confidence: number;
}

export interface RouteDecision {
  intent: Intent;
  domain: Domain;
  confidence: number;
  /** Keywords that decided the route (shown in the trace). */
  matched: string[];
  /** The user's assistant choice was overridden by the detected domain. */
  overriddenHint?: Domain;
  /** Reserved action detected (attribution, signature, payment…). */
  reservedAction?: string;
  /** Amounts and dates found in the question (deterministic extraction). */
  entities: QuestionEntities;
}

export interface QuestionEntities {
  amounts: number[];
  dates: Date[];
  articles: string[];
}

export interface AgentTraceStep {
  agent: string;
  action: string;
  ok: boolean;
  ms: number;
  detail?: string;
}

/** Legal passage, same shape as the existing /chat contract. */
export interface AnswerSource {
  key: string;
  chunkId: number;
  documentId: number;
  document: string;
  title: string;
  article: string | null;
  content: string;
  score: number;
  sourceType: string;
  sourceTypeLabel: string;
  legalStatus: string;
  legalStatusLabel: string;
  reference: string | null;
  version: string | null;
  sourceUrl: string | null;
  validated: boolean;
  /** semantic (Qdrant) or lexical (article number) */
  retrieval?: 'semantic' | 'lexical';
}

export interface RuleSource {
  text: string;
  article?: string;
  version: string;
  kind: 'REGLEMENTAIRE' | 'CONTRACTUEL' | 'INTERNE_AFI' | 'INDICATIF';
}

export type RuleValidationStatus = 'VALIDE_AFI' | 'A_VALIDER' | 'BLOQUE';

export interface Calculation {
  ruleCode: string;
  ruleVersion: string;
  label: string;
  category: RuleSource['kind'];
  source: RuleSource;
  validation: { status: RuleValidationStatus; validatedAt?: string | null };
  inputs: Record<string, unknown>;
  steps: string[];
  result: {
    date?: string | null;
    days?: number | null;
    amount?: number | null;
    value?: string | null;
  };
  warnings: string[];
}

export interface AgentContext {
  user: AuthUser;
  question: string;
  lang: LanguageInfo;
  route: RouteDecision;
  chatId?: number;
  marcheId?: number;
  history: { question: string; answer: string }[];
  trace: AgentTraceStep[];
  /** Reference date for computations (defaults to now; tests inject it). */
  now: Date;
}

export interface AgentResult {
  status: ResultStatus;
  domain: Domain;
  assistant: string;
  intent: Intent;
  answer: string;
  sources: AnswerSource[];
  calculations: Calculation[];
  data?: unknown;
  missing: string[];
  warnings: string[];
  humanValidation?: {
    required: true;
    reason: string;
    type?: string;
  };
  agents: string[];
}

export function emptyResult(
  domain: Domain,
  intent: Intent,
  answer = '',
): AgentResult {
  return {
    status: 'OK',
    domain,
    assistant: ASSISTANT_NAMES[domain],
    intent,
    answer,
    sources: [],
    calculations: [],
    missing: [],
    warnings: [],
    agents: [],
  };
}

/** Run a step and record it in the trace. */
export async function traced<T>(
  ctx: { trace: AgentTraceStep[] },
  agent: string,
  action: string,
  fn: () => Promise<T> | T,
  detail?: (r: T) => string,
): Promise<T> {
  const start = Date.now();
  try {
    const result = await fn();
    ctx.trace.push({
      agent,
      action,
      ok: true,
      ms: Date.now() - start,
      detail: detail ? detail(result) : undefined,
    });
    return result;
  } catch (error: any) {
    ctx.trace.push({
      agent,
      action,
      ok: false,
      ms: Date.now() - start,
      detail: String(error?.message ?? error).slice(0, 300),
    });
    throw error;
  }
}
