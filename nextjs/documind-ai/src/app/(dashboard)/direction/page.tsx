"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Banknote, Briefcase, Clock, Gauge, TrendingUp } from "lucide-react";
import StatsCard from "@/components/dashboard/StatsCard";
import { apiRequest, errorMessage } from "@/lib/api";

interface Dashboard {
  asOf: string;
  definitions: Record<string, string>;
  demoData: boolean;
  nombreMarches: number;
  parStatut: Record<string, number>;
  montantContrats: number;
  engagements: number;
  paiementsDeclares: number;
  tauxPaiement: number | null;
  avancementMoyen: number | null;
  marchesEnExecution: number;
  marchesEnRetard: number;
  marchesDonneesIncompletes: number;
  missing: string[];
}
interface Late {
  late: { id: number; reference: string; objet: string; endDate: string; delayDays: number; delayProvisional: boolean; steps: string[] }[];
  incomplete: { id: number; reference: string; missing: string[] }[];
  definition: string;
}
interface Risks {
  definition: string;
  risks: { id: number; reference: string; objet: string; niveau: string; score: number; factors: { code: string; detail: string }[] }[];
}
interface Finance {
  periods: { period: string; engagements: number; paiements: number }[];
  definitions: Record<string, string>;
}
interface Deadlines {
  items: { marcheId: number; reference: string; label: string; dueDate: string; daysLeft: number; basis: string }[];
}

const dt = (n: number | null | undefined) => (n == null ? "—" : `${n.toLocaleString("fr-FR")} DT`);
const day = (s: string) => new Date(s).toLocaleDateString("fr-FR", { timeZone: "UTC" });
const LEVEL: Record<string, string> = {
  ELEVE: "bg-red-50 text-destructive",
  MOYEN: "bg-amber-50 text-afi-warm-text",
  FAIBLE: "bg-afi-mist text-afi-deep",
};

export default function DirectionPage() {
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [late, setLate] = useState<Late | null>(null);
  const [risks, setRisks] = useState<Risks | null>(null);
  const [finance, setFinance] = useState<Finance | null>(null);
  const [deadlines, setDeadlines] = useState<Deadlines | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiRequest<Dashboard>("/analytics/dashboard"),
      apiRequest<Late>("/analytics/late"),
      apiRequest<Risks>("/analytics/risks"),
      apiRequest<Finance>("/analytics/finance?groupBy=quarter"),
      apiRequest<Deadlines>("/analytics/deadlines?days=60"),
    ])
      .then(([a, b, c, d, e]) => {
        setDash(a);
        setLate(b);
        setRisks(c);
        setFinance(d);
        setDeadlines(e);
      })
      .catch((e) => setError(errorMessage(e)));
  }, []);

  if (error) return <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-destructive">{error}</p>;
  if (!dash || !late || !risks || !finance || !deadlines) return <p className="text-sm text-muted-foreground">Chargement…</p>;

  if (dash.nombreMarches === 0) {
    return (
      <div className="mx-auto max-w-3xl rounded-lg border bg-white p-5 text-sm">
        <p className="font-semibold text-afi-deep">Aucune donnée de marché enregistrée.</p>
        <p className="mt-1 text-muted-foreground">
          Les indicateurs sont calculés uniquement à partir des marchés saisis ou importés : aucun chiffre n&apos;est estimé.
          Saisissez les marchés dans <Link href="/marches" className="underline">Marchés</Link>.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {dash.demoData && (
        <p className="flex items-center gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-afi-warm-text">
          <AlertTriangle className="h-4 w-4" /> Le portefeuille contient des marchés de démonstration fictifs (référence « DEMO- »).
        </p>
      )}
      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Indicateurs au {day(dash.asOf)}</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <StatsCard title="Marchés" value={dash.nombreMarches} hint={Object.entries(dash.parStatut).map(([k, v]) => `${k} ${v}`).join(" · ")} icon={Briefcase} />
          <StatsCard title="Engagements" value={dt(dash.engagements)} hint={dash.definitions.engagements} icon={Banknote} />
          <StatsCard title="Paiements déclarés" value={dt(dash.paiementsDeclares)} hint={`Taux : ${dash.tauxPaiement ?? "—"} %`} icon={TrendingUp} />
          <StatsCard title="Avancement moyen" value={dash.avancementMoyen == null ? "—" : `${dash.avancementMoyen} %`} hint={dash.definitions.avancementMoyen} icon={Gauge} />
          <StatsCard title="Marchés en retard" value={`${dash.marchesEnRetard} sur ${dash.marchesEnExecution}`} hint={dash.definitions.marchesEnRetard} icon={Clock} />
          <StatsCard title="Données incomplètes" value={dash.marchesDonneesIncompletes} hint="Marchés en exécution dont le retard ne peut pas être calculé" icon={AlertTriangle} />
        </div>
      </section>

      <section className="rounded-lg border bg-white p-4">
        <h2 className="font-semibold text-afi-deep">Marchés en retard</h2>
        {late.late.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">Aucun marché en retard.</p>
        ) : (
          <table className="mt-3 w-full text-sm">
            <thead className="text-start text-xs text-muted-foreground">
              <tr><th className="text-start">Marché</th><th className="text-start">Fin contractuelle</th><th className="text-start">Retard</th><th className="text-start">Justification</th></tr>
            </thead>
            <tbody className="divide-y">
              {late.late.map((m) => (
                <tr key={m.id} className="align-top">
                  <td className="py-2"><Link href={`/marches/${m.id}`} className="font-medium text-afi-ocean underline">{m.reference}</Link><br /><span className="text-xs text-muted-foreground">{m.objet}</span></td>
                  <td className="py-2">{day(m.endDate)}</td>
                  <td className="py-2 font-semibold text-destructive">{m.delayDays} j{m.delayProvisional ? " (à ce jour)" : ""}</td>
                  <td className="py-2 text-xs text-muted-foreground" dir="ltr">{m.steps.join(" · ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {late.incomplete.length > 0 && (
          <p className="mt-3 text-xs text-afi-warm-text">
            Non analysables : {late.incomplete.map((i) => `${i.reference} (${i.missing.join(", ")})`).join(" ; ")}
          </p>
        )}
      </section>

      <section className="rounded-lg border bg-white p-4">
        <h2 className="font-semibold text-afi-deep">Marchés à surveiller</h2>
        <p className="mt-1 text-xs text-muted-foreground">{risks.definition}</p>
        <ul className="mt-3 space-y-2 text-sm">
          {risks.risks.map((r) => (
            <li key={r.id} className="rounded-md border p-2">
              <div className="flex items-center gap-2">
                <span className={`rounded px-1.5 py-0.5 text-xs ${LEVEL[r.niveau]}`}>{r.niveau} · {r.score}</span>
                <Link href={`/marches/${r.id}`} className="font-medium text-afi-ocean underline">{r.reference}</Link>
                <span className="truncate text-xs text-muted-foreground">{r.objet}</span>
              </div>
              <ul className="mt-1 list-disc ps-5 text-xs">{r.factors.map((f, i) => <li key={i}>{f.detail}</li>)}</ul>
            </li>
          ))}
          {risks.risks.length === 0 && <li className="text-muted-foreground">Aucun facteur de risque détecté.</li>}
        </ul>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-lg border bg-white p-4">
          <h2 className="font-semibold text-afi-deep">Engagements et paiements par trimestre</h2>
          <table className="mt-3 w-full text-sm">
            <thead className="text-xs text-muted-foreground"><tr><th className="text-start">Période</th><th className="text-end">Engagements</th><th className="text-end">Paiements</th></tr></thead>
            <tbody className="divide-y">
              {finance.periods.map((p) => (
                <tr key={p.period}><td className="py-1.5">{p.period}</td><td className="text-end">{dt(p.engagements)}</td><td className="text-end">{dt(p.paiements)}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="rounded-lg border bg-white p-4">
          <h2 className="font-semibold text-afi-deep">Échéances des 60 prochains jours</h2>
          <ul className="mt-3 divide-y text-sm">
            {deadlines.items.map((i, k) => (
              <li key={k} className="py-1.5">
                <span className={i.daysLeft < 0 ? "font-semibold text-destructive" : "font-medium"}>{day(i.dueDate)}</span> · {i.reference} — {i.label}
                <span className="block text-xs text-muted-foreground">{i.basis}</span>
              </li>
            ))}
            {deadlines.items.length === 0 && <li className="text-muted-foreground">Aucune échéance calculable.</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}
