"use client";

import { useState } from "react";
import { AlertTriangle, Calculator, ClipboardCheck, Cpu, HelpCircle, ShieldAlert } from "lucide-react";
import type { Calculation, MajedInfo } from "@/lib/types";
import { apiRequest, errorMessage } from "@/lib/api";

const VALIDATION_STYLE: Record<string, { label: string; className: string }> = {
  VALIDE_AFI: { label: "Règle validée AFI", className: "bg-afi-sage text-afi-green-text" },
  A_VALIDER: { label: "Règle à valider par l'AFI", className: "bg-amber-50 text-afi-warm-text" },
  BLOQUE: { label: "Règle bloquée : source manquante", className: "bg-red-50 text-destructive" },
};

const INTENT_LABELS: Record<string, string> = {
  LEGAL_QA: "Question juridique",
  THRESHOLD_CHECK: "Seuils art. 50",
  PROCEDURE_DEADLINE: "Délai de procédure",
  DOSSIER_CHECKLIST: "Pièces du dossier",
  OFFER_COMPARISON: "Comparaison des offres",
  EXECUTION_STATUS: "Situation d'exécution",
  PENALTY_CALC: "Pénalités de retard",
  PAYMENT_DEADLINE: "Délais de paiement",
  FINAL_SETTLEMENT: "Règlement définitif",
  GUARANTEE_ALERTS: "Garanties",
  PORTFOLIO_LATE: "Marchés en retard",
  PORTFOLIO_RISK: "Marchés à risque",
  PORTFOLIO_FINANCE: "Engagements et paiements",
  PORTFOLIO_DEADLINES: "Échéances",
  PORTFOLIO_SUMMARY: "Synthèse DG",
  RESERVED_ACTION: "Action réservée",
  CLARIFY: "Précision demandée",
};

function result(c: Calculation) {
  if (c.result.date) return new Date(c.result.date).toLocaleDateString("fr-FR", { timeZone: "UTC" });
  if (c.result.amount != null && c.ruleCode === "PENALITE_RETARD")
    return `${c.result.amount.toLocaleString("fr-FR")} DT`;
  return c.result.value ?? "—";
}

function CalculationCard({ c }: { c: Calculation }) {
  const v = VALIDATION_STYLE[c.validation.status];
  return (
    <div className="rounded-md border bg-white p-3 text-xs" dir="ltr">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 font-semibold text-afi-deep">
          <Calculator className="h-3.5 w-3.5" /> {c.label}
        </p>
        <span className={`rounded px-1.5 py-0.5 ${v.className}`}>{v.label}</span>
      </div>
      <p className="mt-1 text-base font-bold">{result(c)}</p>
      <p className="mt-1 text-muted-foreground">
        {c.source.text}
        {c.source.article ? ` — ${c.source.article}` : ""} · version : {c.source.version} · règle {c.ruleCode} v{c.ruleVersion}
      </p>
      {c.steps.length > 0 && (
        <ol className="mt-2 list-decimal space-y-0.5 ps-4">
          {c.steps.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
      )}
      {c.warnings.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-afi-warm-text">Hypothèses et réserves ({c.warnings.length})</summary>
          <ul className="mt-1 list-disc space-y-0.5 ps-4 text-muted-foreground">
            {c.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export default function MajedPanel({ majed, question }: { majed: MajedInfo; question?: string }) {
  const [requestState, setRequestState] = useState<"idle" | "sent" | string>("idle");
  const hv = majed.humanValidation;

  async function prepareRequest() {
    try {
      await apiRequest("/validations", {
        method: "POST",
        body: JSON.stringify({
          type: hv?.type && hv.type !== "MODIFICATION_CONTRAT" ? hv.type : "AUTRE",
          title: (question || hv?.reason || "Demande préparée par Majed").slice(0, 200),
          draft: `Demande formulée à Majed : ${question ?? ""}\n\nMotif : ${hv?.reason ?? ""}`,
          marcheId: majed.marcheId ?? undefined,
          payload: { agentRunId: majed.agentRunId, calculations: majed.calculations },
        }),
      });
      setRequestState("sent");
    } catch (e) {
      setRequestState(errorMessage(e));
    }
  }

  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="rounded-full bg-afi-deep px-2 py-0.5 font-medium text-white">{majed.assistant}</span>
        <span className="rounded-full bg-afi-mist px-2 py-0.5 text-afi-deep">{INTENT_LABELS[majed.intent] ?? majed.intent}</span>
        <span className="rounded-full border px-2 py-0.5 text-muted-foreground">langue : {majed.language}</span>
      </div>

      {majed.calculations.length > 0 && (
        <div className="space-y-2">
          {majed.calculations.map((c, i) => (
            <CalculationCard key={`${c.ruleCode}-${i}`} c={c} />
          ))}
        </div>
      )}

      {majed.missing.length > 0 && (
        <div className="rounded-md bg-afi-mist px-3 py-2 text-xs text-afi-deep">
          <p className="flex items-center gap-1.5 font-semibold">
            <HelpCircle className="h-3.5 w-3.5" /> Informations manquantes
          </p>
          <ul className="mt-1 list-disc ps-4">
            {majed.missing.map((m, i) => (
              <li key={i}>{m}</li>
            ))}
          </ul>
        </div>
      )}

      {majed.warnings.length > 0 && (
        <details className="rounded-md bg-amber-50 px-3 py-2 text-xs text-afi-warm-text">
          <summary className="flex cursor-pointer items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5" /> Points de vigilance ({majed.warnings.length})
          </summary>
          <ul className="mt-1 list-disc space-y-0.5 ps-4">
            {majed.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </details>
      )}

      {hv?.required && (
        <div className="rounded-md border border-afi-deep/30 bg-white px-3 py-2 text-xs">
          <p className="flex items-center gap-1.5 font-semibold text-afi-deep">
            <ShieldAlert className="h-3.5 w-3.5" /> Validation humaine requise
          </p>
          <p className="mt-0.5 text-muted-foreground">{hv.reason}</p>
          {requestState === "sent" ? (
            <p className="mt-1 text-afi-green-text">Demande de validation créée (menu Validations).</p>
          ) : (
            <button
              onClick={prepareRequest}
              className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-primary-foreground"
            >
              <ClipboardCheck className="h-3.5 w-3.5" /> Préparer une demande de validation
            </button>
          )}
          {requestState !== "idle" && requestState !== "sent" && <p className="mt-1 text-destructive">{requestState}</p>}
        </div>
      )}

      <details className="text-[11px] text-muted-foreground">
        <summary className="flex cursor-pointer items-center gap-1">
          <Cpu className="h-3 w-3" /> Traitement : {majed.agents.join(" → ")}
          {majed.durationMs != null ? ` · ${majed.durationMs} ms` : ""}
        </summary>
        <ul className="mt-1 space-y-0.5 font-mono" dir="ltr">
          {majed.trace.map((s, i) => (
            <li key={i} className={s.ok ? "" : "text-destructive"}>
              {s.ok ? "✓" : "✗"} {s.agent}.{s.action} ({s.ms} ms){s.detail ? ` — ${s.detail}` : ""}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
