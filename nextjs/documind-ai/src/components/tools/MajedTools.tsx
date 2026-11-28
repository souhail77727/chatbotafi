"use client";

import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { apiRequest, errorMessage } from "@/lib/api";
import type { Calculation } from "@/lib/types";

const field = "w-full rounded-md border bg-white px-2.5 py-2 text-sm outline-none focus:ring-2 focus:ring-ring";

interface RuleInfo {
  code: string;
  version: string;
  label: string;
  trigger: string;
  blocked?: string;
  variants?: { key: string; label: string }[];
  validation: { status: string };
}

/** Deadline calculator over the versioned rule registry (POST /rules/compute). */
export function DeadlineTool() {
  const [rules, setRules] = useState<RuleInfo[]>([]);
  const [code, setCode] = useState("");
  const [trigger, setTrigger] = useState("");
  const [variant, setVariant] = useState("");
  const [result, setResult] = useState<Calculation | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ deadlines: RuleInfo[] }>("/rules")
      .then((r) => {
        setRules(r.deadlines);
        setCode(r.deadlines[0]?.code ?? "");
      })
      .catch((e) => setError(errorMessage(e)));
  }, []);
  const rule = rules.find((r) => r.code === code);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      setResult(
        await apiRequest<Calculation>("/rules/compute", {
          method: "POST",
          body: JSON.stringify({ ruleCode: code, trigger, variant: variant || undefined }),
        }),
      );
    } catch (err) {
      setResult(null);
      setError(errorMessage(err));
    }
  }

  return (
    <section id="delais" className="space-y-3 rounded-lg border bg-white p-4">
      <h2 className="font-semibold text-afi-deep">Calcul d&apos;un délai réglementaire</h2>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium sm:col-span-2">
          Règle
          <select value={code} onChange={(e) => { setCode(e.target.value); setVariant(""); setResult(null); }} className={`${field} mt-1`}>
            {rules.map((r) => (
              <option key={r.code} value={r.code}>
                {r.label}{r.blocked ? " (bloquée)" : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium">
          {rule?.trigger ?? "Fait générateur"}
          <input required type="date" value={trigger} onChange={(e) => setTrigger(e.target.value)} className={`${field} mt-1`} />
        </label>
        {rule?.variants?.length ? (
          <label className="text-sm font-medium">
            Cas particulier
            <select value={variant} onChange={(e) => setVariant(e.target.value)} className={`${field} mt-1`}>
              <option value="">Cas général</option>
              {rule.variants.map((v) => <option key={v.key} value={v.key}>{v.label}</option>)}
            </select>
          </label>
        ) : <div />}
        <button className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground sm:col-span-2">Calculer</button>
      </form>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {result && (
        <div className="rounded-md border p-3 text-sm">
          <p className="text-lg font-bold">
            {result.result.date ? new Date(result.result.date).toLocaleDateString("fr-FR", { timeZone: "UTC" }) : "Non calculable"}
          </p>
          <p className="text-xs text-muted-foreground">{result.source.text} {result.source.article ? `— ${result.source.article}` : ""} · {result.validation.status === "VALIDE_AFI" ? "règle validée AFI" : result.validation.status === "BLOQUE" ? "règle bloquée" : "règle à valider par l'AFI"}</p>
          <ol className="mt-2 list-decimal ps-5 text-xs">{result.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
          <ul className="mt-2 list-disc ps-5 text-xs text-afi-warm-text">{result.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </div>
      )}
    </section>
  );
}

interface OfferRow {
  soumissionnaire: string;
  montantDeclare: string;
}
interface OfferResult {
  moyenne: number;
  warnings: string[];
  offres: {
    soumissionnaire: string;
    montantDeclare: number;
    montantRecalcule: number | null;
    rangIndicatif: number;
    ecartEstimation: number | null;
    ecartMoyenne: number;
    anomalies: string[];
  }[];
}

/** Arithmetic comparison of financial offers (Document Intelligence agent). */
export function OfferTool() {
  const [rows, setRows] = useState<OfferRow[]>([
    { soumissionnaire: "", montantDeclare: "" },
    { soumissionnaire: "", montantDeclare: "" },
  ]);
  const [estimation, setEstimation] = useState("");
  const [result, setResult] = useState<OfferResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      setResult(
        await apiRequest<OfferResult>("/majed/tools/offers/compare", {
          method: "POST",
          body: JSON.stringify({
            estimation: estimation ? Number(estimation.replace(/\s/g, "").replace(",", ".")) : null,
            offres: rows
              .filter((r) => r.soumissionnaire.trim())
              .map((r) => ({ soumissionnaire: r.soumissionnaire, montantDeclare: Number(r.montantDeclare.replace(/\s/g, "").replace(",", ".")) })),
          }),
        }),
      );
    } catch (err) {
      setResult(null);
      setError(errorMessage(err));
    }
  }

  return (
    <section id="offres" className="space-y-3 rounded-lg border bg-white p-4">
      <h2 className="font-semibold text-afi-deep">Comparaison arithmétique des offres</h2>
      <p className="text-xs text-muted-foreground">Ordre indicatif sur le prix seul : ni évaluation, ni élimination, ni attribution.</p>
      <form onSubmit={submit} className="space-y-2">
        {rows.map((r, i) => (
          <div key={i} className="flex gap-2">
            <input placeholder="Soumissionnaire" value={r.soumissionnaire} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, soumissionnaire: e.target.value } : x)))} className={field} dir="auto" />
            <input placeholder="Montant (DT)" value={r.montantDeclare} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, montantDeclare: e.target.value } : x)))} className={field} />
            <button type="button" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Retirer" className="px-1 text-muted-foreground"><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setRows([...rows, { soumissionnaire: "", montantDeclare: "" }])} className="flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs"><Plus className="h-3.5 w-3.5" /> Offre</button>
          <input placeholder="Estimation administrative (facultatif)" value={estimation} onChange={(e) => setEstimation(e.target.value)} className={`${field} max-w-xs`} />
          <button className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground">Comparer</button>
        </div>
      </form>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {result && (
        <div className="text-sm">
          <table className="w-full">
            <thead className="text-xs text-muted-foreground"><tr><th className="text-start">Rang indicatif</th><th className="text-start">Soumissionnaire</th><th className="text-end">Montant</th><th className="text-end">Écart moyenne</th><th className="text-end">Écart estimation</th></tr></thead>
            <tbody className="divide-y">
              {result.offres.map((o) => (
                <tr key={o.soumissionnaire}><td className="py-1">{o.rangIndicatif}</td><td dir="auto">{o.soumissionnaire}</td><td className="text-end">{(o.montantRecalcule ?? o.montantDeclare).toLocaleString("fr-FR")}</td><td className="text-end">{o.ecartMoyenne} %</td><td className="text-end">{o.ecartEstimation ?? "—"}{o.ecartEstimation != null ? " %" : ""}</td></tr>
              ))}
            </tbody>
          </table>
          <ul className="mt-2 list-disc ps-5 text-xs text-afi-warm-text">{result.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </div>
      )}
    </section>
  );
}
