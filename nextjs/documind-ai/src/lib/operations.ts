/**
 * Operational data layer of the Majed front end (projects, deadlines, alerts,
 * declarations).
 *
 * Every call goes to an existing backend endpoint. Features that need an
 * endpoint the backend does not expose yet (declarations, investor projects,
 * contractual milestones, T-5/T/T+5 alert levels, version history) go through
 * `probe()`: the real endpoint is called, and a 404 is reported as
 * "awaiting backend integration" instead of being faked. As soon as the
 * backend implements the contract documented in docs/MAJED_FRONTEND_MVP.md,
 * the screens use it without any front-end change.
 *
 * The front end never computes a deadline or an alert level: it only displays
 * what the backend returns.
 */
import { ApiError, apiRequest } from "./api";

// ---------------------------------------------------------------------------
// Existing contracts (backend/src/majed/majed.controllers.ts)
// ---------------------------------------------------------------------------

/** Project category. Only ENTREPRENEUR exists in the backend today (Marche). */
export type ProjectType = "ENTREPRENEUR" | "INVESTISSEUR";

export const PROJECT_TYPE_LABELS: Record<ProjectType, string> = {
  ENTREPRENEUR: "Projet entrepreneur",
  INVESTISSEUR: "Projet investisseur",
};

export interface MarcheRow {
  id: number;
  reference: string;
  objet: string;
  nature: string;
  procedure: string;
  status: string;
  direction: string | null;
  titulaire: string | null;
  montantContrat: number | null;
  montantEstime: number | null;
  avancementPhysique: number | null;
  confidential: boolean;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
  _count: { ordres: number; decomptes: number; garanties: number; avenants: number };
}

/** A Marche is a contract won by a company: an entrepreneur project. */
export function projectTypeOf(m: Pick<MarcheRow, "id">): ProjectType {
  void m;
  return "ENTREPRENEUR";
}

/** GET /analytics/deadlines: deadlines computed by the backend rules engine. */
export interface DeadlineItem {
  marcheId: number;
  reference: string;
  type: string;
  label: string;
  dueDate: string;
  daysLeft: number;
  basis: string;
}
export interface DeadlinesResponse {
  asOf: string;
  horizonDays: number;
  items: DeadlineItem[];
}

export type AlertSeverity = "INFO" | "ATTENTION" | "CRITIQUE";
export type AlertStatus = "OPEN" | "ACK" | "RESOLVED";

/** GET /alerts: persisted alerts (backend AlertsService). */
export interface BackendAlert {
  id: number;
  key: string;
  type: string;
  severity: AlertSeverity;
  title: string;
  message: string;
  basis: Record<string, unknown> | null;
  status: AlertStatus;
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
  marche: { id: number; reference: string; isDemo: boolean } | null;
  /**
   * Awaiting backend: level of the declaration-based rule (T-5 / T / T+5)
   * and visibility escalation. Displayed only when the backend sends it.
   */
  level?: AlertLevel | null;
  escalated?: boolean | null;
}

export type AlertLevel = "T_MINUS_5" | "T" | "T_PLUS_5";

export const ALERT_LEVEL_LABELS: Record<AlertLevel, string> = {
  T_MINUS_5: "Préventive (T-5)",
  T: "Échéance atteinte (T)",
  T_PLUS_5: "Retard escaladé (T+5)",
};

export const SEVERITY_LABELS: Record<AlertSeverity, string> = {
  CRITIQUE: "Critique",
  ATTENTION: "Attention",
  INFO: "Information",
};

export const ALERT_STATUS_LABELS: Record<AlertStatus, string> = {
  OPEN: "Ouverte",
  ACK: "Vue",
  RESOLVED: "Résolue",
};

/**
 * Days remaining / overdue, only when the backend put them in the alert's
 * basis (deadline alerts carry `daysLeft`). Never recomputed here.
 */
export function backendDaysLeft(alert: BackendAlert): number | null {
  const v = alert.basis?.daysLeft;
  return typeof v === "number" ? v : null;
}

export function listMarches(q?: string) {
  return apiRequest<MarcheRow[]>(`/marches${q ? `?q=${encodeURIComponent(q)}` : ""}`);
}

export function listDeadlines(days = 60) {
  return apiRequest<DeadlinesResponse>(`/analytics/deadlines?days=${days}`);
}

export function listAlerts(status?: AlertStatus) {
  return apiRequest<BackendAlert[]>(`/alerts${status ? `?status=${status}` : ""}`);
}

// ---------------------------------------------------------------------------
// Contracts awaiting backend integration
// ---------------------------------------------------------------------------

export type Probe<T> =
  | { available: true; data: T }
  | { available: false; endpoint: string };

/**
 * Calls a contract that may not exist yet. A 404 (route unknown to NestJS)
 * means "awaiting backend"; every other error is a real error and is thrown.
 */
export async function probe<T>(endpoint: string, options?: RequestInit): Promise<Probe<T>> {
  try {
    return { available: true, data: await apiRequest<T>(endpoint, options) };
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 405)) {
      return { available: false, endpoint: `${options?.method ?? "GET"} ${endpoint}` };
    }
    throw e;
  }
}

/** Contractual or documented milestone (awaiting backend). */
export interface Milestone {
  id: number;
  projectId: number;
  label: string;
  /** Deadline as recorded/validated in the backend, never typed in the UI. */
  deadline: string | null;
  deadlineSource: string | null;
  /** Backend state of the milestone. */
  status: "A_VENIR" | "DECLARE" | "DECLARE_EN_RETARD" | "EN_RETARD" | "SANS_ECHEANCE";
  deadlineChangedAt?: string | null;
}

/** Completed-work declaration (awaiting backend). */
export interface Declaration {
  id: number;
  projectId: number;
  projectType: ProjectType;
  projectReference: string;
  milestoneId: number | null;
  milestoneLabel: string | null;
  description: string;
  observedAt: string;
  observations: string | null;
  attachments: { id: number; name: string }[];
  declaredBy: { id: number; name: string };
  createdAt: string;
  /** Backend comparison with the deadline: before or after D. */
  timing?: "AVANT_ECHEANCE" | "APRES_ECHEANCE" | "SANS_ECHEANCE" | null;
}

export interface DeclarationInput {
  projectId: number;
  projectType: ProjectType;
  milestoneId: number | null;
  description: string;
  observedAt: string;
  observations?: string;
}

/** Roles offered the declaration form; the backend contract has the last word. */
export const DECLARERS = ["ADMIN", "MARCHES", "EXECUTION", "FINANCE"];

export const PENDING_CONTRACTS = {
  declarationsList: "/declarations",
  projectDeclarations: (id: number) => `/marches/${id}/declarations`,
  milestones: (id: number) => `/marches/${id}/milestones`,
  investorProjects: "/projets-investisseurs",
  escalatedAlerts: "/alerts/escalated",
  documentVersions: (id: number) => `/documents/${id}/versions`,
};

export function probeDeclarations(take = 20) {
  return probe<Declaration[]>(`${PENDING_CONTRACTS.declarationsList}?take=${take}`);
}

export function probeProjectDeclarations(id: number) {
  return probe<Declaration[]>(PENDING_CONTRACTS.projectDeclarations(id));
}

export function probeMilestones(id: number) {
  return probe<Milestone[]>(PENDING_CONTRACTS.milestones(id));
}

export function probeInvestorProjects() {
  return probe<unknown[]>(PENDING_CONTRACTS.investorProjects);
}

export function probeEscalatedAlerts() {
  return probe<BackendAlert[]>(PENDING_CONTRACTS.escalatedAlerts);
}

/** Submits a declaration. The author is the authenticated user (token). */
export function submitDeclaration(input: DeclarationInput, files: File[] = []) {
  const endpoint = PENDING_CONTRACTS.projectDeclarations(input.projectId);
  if (files.length === 0) {
    return probe<Declaration>(endpoint, { method: "POST", body: JSON.stringify(input) });
  }
  const form = new FormData();
  form.append("payload", JSON.stringify(input));
  for (const f of files) form.append("files", f);
  return probe<Declaration>(endpoint, { method: "POST", body: form });
}

// ---------------------------------------------------------------------------
// Formatting helpers (display only)
// ---------------------------------------------------------------------------

export const day = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleDateString("fr-FR", { timeZone: "UTC" }) : "—";

export const dateTime = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleString("fr-FR") : "—";

export const amount = (n: number | null | undefined) =>
  n == null ? "—" : `${n.toLocaleString("fr-FR")} DT`;

/** Label of a number of days returned by the backend. */
export function daysLabel(n: number | null): string {
  if (n == null) return "—";
  if (n === 0) return "aujourd'hui";
  return n > 0 ? `dans ${n} j` : `${-n} j de retard`;
}
