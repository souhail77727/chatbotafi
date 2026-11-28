"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { apiRequest, errorMessage } from "@/lib/api";
import { useSession } from "@/components/providers/SessionProvider";
import type { Calculation } from "@/lib/types";

interface Detail {
  id: number;
  reference: string;
  objet: string;
  nature: string;
  procedure: string;
  status: string;
  titulaire: string | null;
  montantContrat: number | null;
  delaiExecution: number | null;
  delaiUnite: string | null;
  penaliteTauxJournalier: number | null;
  penaliteSource: string | null;
  avancementPhysique: number | null;
  avancementPrevu: number | null;
  isDemo: boolean;
  ordres: { id: number; numero: string; type: string; date: string; jours: number | null; validated: boolean }[];
  decomptes: { id: number; numero: string; type: string; montant: number; status: string; dateConstatation: string | null; datePaiement: string | null }[];
  garanties: { id: number; type: string; montant: number | null; dateEcheance: string | null; status: string }[];
  avenants: { id: number; numero: string; objet: string; joursDelta: number | null; montantDelta: number | null; status: string }[];
  receptions: { id: number; type: string; date: string }[];
  situation: { endDate: string | null; delayDays: number | null; delayProvisional: boolean; missing: string[]; steps: string[] };
  risk: { code: string; detail: string }[];
  penalty: Calculation | null;
  penaltyMissing: string[];
}

const day = (s: string | null) => (s ? new Date(s).toLocaleDateString("fr-FR", { timeZone: "UTC" }) : "—");
const dt = (n: number | null | undefined) => (n == null ? "—" : `${n.toLocaleString("fr-FR")} DT`);
const field = "rounded-md border bg-white px-2 py-1 text-xs";

export default function MarcheDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useSession();
  const [m, setM] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [os, setOs] = useState({ numero: "", type: "DEMARRAGE", date: "", jours: "" });
  const canWrite = !!user && ["ADMIN", "MARCHES", "EXECUTION"].includes(user.role);

  const load = useCallback(() => {
    apiRequest<Detail>(`/marches/${id}`).then(setM).catch((e) => setError(errorMessage(e)));
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  async function act(path: string, body?: object) {
    setError(null);
    try {
      await apiRequest(path, { method: "POST", body: body ? JSON.stringify(body) : undefined });
      load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  if (error && !m) return <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-destructive">{error}</p>;
  if (!m) return <p className="text-sm text-muted-foreground">Chargement…</p>;

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <Link href="/marches" className="inline-flex items-center gap-1 text-sm text-afi-ocean"><ArrowLeft className="h-4 w-4 rtl:rotate-180" /> Marchés</Link>
      <section className="rounded-lg border bg-white p-4">
        <h2 className="text-lg font-bold text-afi-deep">{m.reference} {m.isDemo && <span className="rounded bg-amber-50 px-1.5 text-xs text-afi-warm-text">données fictives de démonstration</span>}</h2>
        <p className="text-sm" dir="auto">{m.objet}</p>
        <div className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
          <p>Nature : {m.nature} · {m.procedure}</p>
          <p>Statut : {m.status}</p>
          <p>Titulaire : {m.titulaire ?? "—"}</p>
          <p>Montant : {dt(m.montantContrat)}</p>
          <p>Délai : {m.delaiExecution ?? "—"} {m.delaiUnite?.toLowerCase() ?? ""}</p>
          <p>Avancement : {m.avancementPhysique ?? "—"} % (prévu {m.avancementPrevu ?? "—"} %)</p>
        </div>
      </section>

      <section className="rounded-lg border bg-white p-4 text-sm">
        <h3 className="font-semibold text-afi-deep">Situation calculée (moteur de règles)</h3>
        <p className="mt-1">Fin contractuelle : <strong>{day(m.situation.endDate)}</strong> · Retard : <strong>{m.situation.delayDays ?? "non calculable"}{m.situation.delayDays != null ? " j" : ""}</strong>{m.situation.delayProvisional ? " (à ce jour)" : ""}</p>
        {m.situation.steps.length > 0 && <ol className="mt-2 list-decimal ps-5 text-xs text-muted-foreground" dir="ltr">{m.situation.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>}
        {m.situation.missing.length > 0 && <p className="mt-2 text-xs text-afi-warm-text">Données manquantes : {m.situation.missing.join(" ; ")}</p>}
        {m.penalty && m.penalty.result.amount != null && (
          <p className="mt-2">Pénalités indicatives : <strong>{dt(m.penalty.result.amount)}</strong> <span className="text-xs text-muted-foreground">({m.penalty.source.text}) — à valider par le service habilité</span></p>
        )}
        {m.penaltyMissing.length > 0 && <p className="mt-1 text-xs text-afi-warm-text">Pénalités non calculables : {m.penaltyMissing.join(" ; ")}</p>}
        {m.risk.length > 0 && <ul className="mt-2 list-disc ps-5 text-xs">{m.risk.map((r, i) => <li key={i}>{r.detail}</li>)}</ul>}
      </section>

      <section className="rounded-lg border bg-white p-4 text-sm">
        <h3 className="font-semibold text-afi-deep">Ordres de service</h3>
        <ul className="mt-2 divide-y">
          {m.ordres.map((o) => (
            <li key={o.id} className="flex items-center justify-between py-1.5">
              <span>{o.numero} · {o.type} · {day(o.date)}{o.jours ? ` · +${o.jours} j` : ""}</span>
              {o.validated ? (
                <span className="flex items-center gap-1 text-xs text-afi-green-text"><CheckCircle2 className="h-3.5 w-3.5" /> pièce validée</span>
              ) : canWrite ? (
                <button onClick={() => act(`/marches/ordres-service/${o.id}/validate`)} className="rounded border px-2 py-0.5 text-xs">Valider la pièce</button>
              ) : (
                <span className="text-xs text-afi-warm-text">non validé</span>
              )}
            </li>
          ))}
        </ul>
        {canWrite && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              act(`/marches/${m.id}/ordres-service`, os);
            }}
            className="mt-3 flex flex-wrap gap-2"
          >
            <input required placeholder="N°" value={os.numero} onChange={(e) => setOs({ ...os, numero: e.target.value })} className={field} />
            <select value={os.type} onChange={(e) => setOs({ ...os, type: e.target.value })} className={field}>
              {["DEMARRAGE", "ARRET", "REPRISE", "PROLONGATION", "AUTRE"].map((t) => <option key={t}>{t}</option>)}
            </select>
            <input required type="date" value={os.date} onChange={(e) => setOs({ ...os, date: e.target.value })} className={field} />
            {os.type === "PROLONGATION" && <input placeholder="jours" value={os.jours} onChange={(e) => setOs({ ...os, jours: e.target.value })} className={field} />}
            <button className="rounded-md bg-primary px-2.5 py-1 text-xs text-primary-foreground">Ajouter l&apos;OS</button>
          </form>
        )}
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-lg border bg-white p-4 text-sm">
          <h3 className="font-semibold text-afi-deep">Décomptes (statuts déclarés)</h3>
          <ul className="mt-2 divide-y text-xs">
            {m.decomptes.map((d) => <li key={d.id} className="py-1">{d.numero} · {dt(d.montant)} · {d.status} · constaté {day(d.dateConstatation)} · payé {day(d.datePaiement)}</li>)}
            {m.decomptes.length === 0 && <li className="text-muted-foreground">Aucun décompte saisi.</li>}
          </ul>
        </section>
        <section className="rounded-lg border bg-white p-4 text-sm">
          <h3 className="font-semibold text-afi-deep">Garanties, avenants, réceptions</h3>
          <ul className="mt-2 space-y-1 text-xs">
            {m.garanties.map((g) => <li key={`g${g.id}`}>Garantie {g.type} · {dt(g.montant)} · échéance {day(g.dateEcheance)} · {g.status}</li>)}
            {m.avenants.map((a) => <li key={`a${a.id}`}>Avenant {a.numero} · {a.status} · {a.joursDelta ?? 0} j · {dt(a.montantDelta)}</li>)}
            {m.receptions.map((r) => <li key={`r${r.id}`}>Réception {r.type} le {day(r.date)}</li>)}
            {m.garanties.length + m.avenants.length + m.receptions.length === 0 && <li className="text-muted-foreground">Aucune donnée saisie.</li>}
          </ul>
        </section>
      </div>
      {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-destructive">{error}</p>}
    </div>
  );
}
