"use client";

import { useCallback, useEffect, useState } from "react";
import { Radar } from "lucide-react";
import { apiRequest, errorMessage } from "@/lib/api";

interface Source {
  id: number;
  name: string;
  url: string;
  category: string;
  lastCheckedAt: string | null;
  snapshots: { status: string; changed: boolean; httpStatus: number | null; error: string | null }[];
  _count: { snapshots: number };
}
interface CheckResult {
  summary: string;
  results: { source: string; status: string; firstSnapshot?: boolean; changed?: boolean; newLinks?: { url: string; text: string }[]; error?: string }[];
}

export default function VeillePage() {
  const [sources, setSources] = useState<Source[] | null>(null);
  const [result, setResult] = useState<CheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    apiRequest<Source[]>("/monitoring/sources").then(setSources).catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function run(path: string) {
    setBusy(true);
    setError(null);
    try {
      const r = await apiRequest<CheckResult | Source[]>(path, { method: "POST" });
      if (!Array.isArray(r)) setResult(r);
      load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <p className="text-sm text-muted-foreground">
        Collecte à la demande des pages publiques du portail national de la commande publique (ONMP / HAICOP) : empreinte du
        texte et liste des liens, comparées au relevé précédent. Ce n&apos;est pas une surveillance en temps réel, et la collecte ne
        vaut pas validation : chaque nouveauté doit être examinée par l&apos;administrateur juridique avant d&apos;être versée dans la base.
      </p>
      <div className="flex flex-wrap gap-2">
        {sources?.length === 0 && (
          <button disabled={busy} onClick={() => run("/monitoring/sources/defaults")} className="rounded-md border bg-white px-3 py-1.5 text-sm">
            Ajouter les sources officielles du cahier des charges
          </button>
        )}
        <button disabled={busy || !sources?.length} onClick={() => run("/monitoring/check")} className="flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-50">
          <Radar className="h-4 w-4" /> {busy ? "Vérification…" : "Lancer la vérification"}
        </button>
      </div>
      {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-destructive">{error}</p>}
      {result && (
        <div className="rounded-lg border bg-white p-3 text-sm">
          <p className="font-semibold text-afi-deep">{result.summary}</p>
          <ul className="mt-2 space-y-1 text-xs">
            {result.results.map((r, i) => (
              <li key={i}>
                {r.source} : {r.status === "OK" ? (r.firstSnapshot ? "premier relevé enregistré" : r.changed ? `changement détecté, ${r.newLinks?.length ?? 0} nouveau(x) lien(s)` : "aucun changement") : `erreur (${r.error ?? "inconnue"})`}
                {r.newLinks?.slice(0, 10).map((l) => (
                  <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="ms-4 block text-afi-ocean underline">{l.text || l.url}</a>
                ))}
              </li>
            ))}
          </ul>
        </div>
      )}
      <ul className="space-y-2">
        {sources?.map((s) => (
          <li key={s.id} className="rounded-lg border bg-white p-3 text-sm">
            <p className="font-medium">{s.name}</p>
            <a href={s.url} target="_blank" rel="noreferrer" className="text-xs text-afi-ocean underline">{s.url}</a>
            <p className="text-xs text-muted-foreground">
              {s._count.snapshots} relevé(s) · dernier : {s.lastCheckedAt ? new Date(s.lastCheckedAt).toLocaleString("fr-FR") : "jamais"}
              {s.snapshots[0] ? ` · ${s.snapshots[0].status}${s.snapshots[0].error ? ` (${s.snapshots[0].error})` : ""}` : ""}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
