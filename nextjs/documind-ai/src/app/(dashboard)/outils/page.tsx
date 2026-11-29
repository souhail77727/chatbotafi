"use client";

import { useState } from "react";
import { AlertTriangle, Calculator } from "lucide-react";
import { apiRequest, errorMessage } from "@/lib/api";
import { DeadlineTool, OfferTool } from "@/components/tools/MajedTools";

interface CheckResult {
  result: "ELIGIBLE" | "SOUS_LE_SEUIL" | "AU_DESSUS_DU_PLAFOND";
  category: { label: string; min: number; max: number };
  explanation: string;
  calculation: string;
  source: { text: string; article: string; version: string; status: string };
  warnings: string[];
}

const RESULT_STYLE = {
  ELIGIBLE: { label: "Dans la fourchette de l'article 50", className: "bg-afi-sage text-afi-green-text" },
  SOUS_LE_SEUIL: { label: "Sous le seuil de l'article 50", className: "bg-afi-mist text-afi-deep" },
  AU_DESSUS_DU_PLAFOND: { label: "Au-dessus du plafond de l'article 50", className: "bg-amber-50 text-afi-warm-text" },
};

const field = "w-full rounded-md border bg-white px-2.5 py-2 text-sm outline-none focus:ring-2 focus:ring-ring";

export default function OutilsPage() {
  const [nature, setNature] = useState("TRAVAUX");
  const [secteurTic, setSecteurTic] = useState(false);
  const [montant, setMontant] = useState("");
  const [result, setResult] = useState<CheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setResult(
        await apiRequest<CheckResult>("/tools/procedure-simplifiee", {
          method: "POST",
          body: JSON.stringify({ nature, secteurTic, montantTTC: montant }),
        }),
      );
    } catch (err) {
      setResult(null);
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <p className="text-sm text-muted-foreground">
        Calcul déterministe (sans IA générative) de la fourchette de la procédure simplifiée selon l&apos;article 50 du
        décret n° 2014-1039. Outil d&apos;aide : le choix de la procédure reste de la compétence de l&apos;acheteur public.
      </p>

      <form onSubmit={submit} className="grid gap-4 rounded-lg border bg-white p-4 sm:grid-cols-2">
        <label className="text-sm font-medium">
          Nature de la commande
          <select className={`${field} mt-1`} value={nature} onChange={(e) => setNature(e.target.value)}>
            <option value="TRAVAUX">Travaux</option>
            <option value="FOURNITURES">Fournitures de biens</option>
            <option value="SERVICES">Services</option>
            <option value="ETUDES">Études</option>
          </select>
        </label>
        <label className="text-sm font-medium">
          Valeur estimée TTC (DT)
          <input
            className={`${field} mt-1`}
            inputMode="decimal"
            value={montant}
            onChange={(e) => setMontant(e.target.value)}
            placeholder="Ex. 350000"
            required
          />
        </label>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input
            type="checkbox"
            checked={secteurTic}
            disabled={nature === "TRAVAUX"}
            onChange={(e) => setSecteurTic(e.target.checked)}
          />
          Secteur de l&apos;informatique et des technologies de la communication
        </label>
        <button
          type="submit"
          disabled={busy || !montant}
          className="inline-flex items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-afi-ocean disabled:opacity-50 sm:col-span-2 sm:justify-self-start"
        >
          <Calculator className="h-4 w-4" /> Vérifier
        </button>
      </form>

      {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-destructive">{error}</p>}

      {result && (
        <div className="space-y-3 rounded-lg border bg-white p-4">
          <span className={`inline-block rounded px-2 py-1 text-sm font-semibold ${RESULT_STYLE[result.result].className}`}>
            {RESULT_STYLE[result.result].label}
          </span>
          <p className="text-sm leading-6">{result.explanation}</p>
          <div className="rounded-md bg-muted px-3 py-2 font-mono text-xs">{result.calculation}</div>
          <div className="text-xs text-muted-foreground">
            <p>
              <strong className="text-foreground">Fondement :</strong> {result.source.text}, {result.source.article} —{" "}
              {result.source.version}.
            </p>
            <p className="mt-1">{result.source.status}.</p>
          </div>
          <ul className="space-y-1 border-t pt-3 text-xs text-afi-warm-text">
            {result.warnings.map((w) => (
              <li key={w} className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {w}
              </li>
            ))}
          </ul>
        </div>
      )}

      <DeadlineTool />
      <OfferTool />
    </div>
  );
}
