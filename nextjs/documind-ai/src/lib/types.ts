export type Role = "ADMIN" | "AGENT" | "DIRECTION" | "MARCHES" | "EXECUTION" | "FINANCE";

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: "Administrateur juridique",
  AGENT: "Agent",
  DIRECTION: "Direction Générale",
  MARCHES: "Service des marchés",
  EXECUTION: "Direction technique",
  FINANCE: "Direction financière",
};

export interface SessionUser {
  id: number;
  email: string;
  name: string;
  role: Role;
  direction?: string | null;
}

export interface Source {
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
  retrieval?: "semantic" | "lexical";
}

export interface Calculation {
  ruleCode: string;
  ruleVersion: string;
  label: string;
  category: string;
  source: { text: string; article?: string; version: string; kind: string };
  validation: { status: "VALIDE_AFI" | "A_VALIDER" | "BLOQUE"; validatedAt?: string | null };
  inputs: Record<string, unknown>;
  steps: string[];
  result: { date?: string | null; days?: number | null; amount?: number | null; value?: string | null };
  warnings: string[];
}

export interface MajedInfo {
  agentRunId: number;
  status: string;
  domain: string;
  assistant: string;
  intent: string;
  language: string;
  marcheId?: number | null;
  agents: string[];
  calculations: Calculation[];
  data?: unknown;
  missing: string[];
  warnings: string[];
  humanValidation?: { required: boolean; reason: string; type?: string } | null;
  routing?: { confidence: number; matched: string[]; overriddenHint: string | null };
  trace: { agent: string; action: string; ok: boolean; ms: number; detail?: string }[];
  durationMs?: number;
}

export interface Message {
  role: "user" | "assistant";
  content: string;
  sources?: Source[];
  conversationId?: number;
  noSource?: boolean;
  flagged?: boolean;
  error?: boolean;
  majed?: MajedInfo | null;
}

export interface ChatSummary {
  id: number;
  title: string;
  createdAt: string;
}

export interface ConversationTurn {
  id: number;
  chatId: number;
  question: string;
  answer: string;
  sources: Source[] | null;
  noSource: boolean;
  flagged: boolean;
  feedback: string | null;
  createdAt: string;
  user?: { id: number; name: string; email: string } | null;
  majed?: MajedInfo | null;
}

export interface KnowledgeDocument {
  id: number;
  name: string;
  product: string;
  type: string;
  size: number;
  status: "Processing" | "Ready" | "Failed" | string;
  sourceType: string;
  title: string | null;
  reference: string | null;
  issuer: string | null;
  publishedAt: string | null;
  effectiveAt: string | null;
  version: string | null;
  legalStatus: string;
  sourceUrl: string | null;
  validated: boolean;
  validatedAt: string | null;
  createdAt: string;
  uploadedBy: { id: number; name: string } | null;
  _count: { chunks: number };
}

export const SOURCE_TYPE_LABELS: Record<string, string> = {
  REGLEMENTAIRE: "Texte réglementaire",
  DOCTRINE_ONMP: "Doctrine ONMP-HAICOP",
  INTERNE_AFI: "Règle interne AFI",
  CONTRACTUEL: "Document contractuel",
  DEMONSTRATION: "Démonstration (non officiel)",
};

export const LEGAL_STATUS_LABELS: Record<string, string> = {
  EN_VIGUEUR: "En vigueur",
  MODIFIE: "Modifié",
  ABROGE: "Abrogé",
  REMPLACE: "Remplacé",
  PROJET: "Projet",
  NON_CONFIRME: "Non confirmé",
};

export const ASSISTANT_SCOPES = [
  "Général",
  "Passation des marchés",
  "Suivi de l’exécution",
  "Direction Générale",
];
