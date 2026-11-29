"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { apiRequest, errorMessage } from "@/lib/api";
import { useSession } from "@/components/providers/SessionProvider";
import { Empty, ErrorNote, Loading, PendingBackend, Tag } from "@/components/ui/states";
import {
  amount,
  listMarches,
  probeInvestorProjects,
  PROJECT_TYPE_LABELS,
  projectTypeOf,
  type MarcheRow,
  type Probe,
  type ProjectType,
} from "@/lib/operations";

const field = "w-full rounded-md border bg-white px-2.5 py-1.5 text-sm outline-none focus:ring-2 focus:ring-ring";
const WRITERS = ["ADMIN", "MARCHES", "EXECUTION"];
const STATUS_LABELS: Record<string, string> = {
  PROGRAMME: "Programmé",
  EN_PREPARATION: "En préparation",
  PUBLIE: "Publié",
  EN_EVALUATION: "En évaluation",
  ATTRIBUE: "Attribué",
  NOTIFIE: "Notifié",
  EN_EXECUTION: "En exécution",
  SUSPENDU: "Suspendu",
  RECEPTION_PROVISOIRE: "Réception provisoire",
  RECEPTION_DEFINITIVE: "Réception définitive",
  CLOS: "Clos",
  RESILIE: "Résilié",
};

type Tab = "ALL" | ProjectType;

export default function MarchesPage() {
  const { user } = useSession();
  const [rows, setRows] = useState<MarcheRow[] | null>(null);
  const [investors, setInvestors] = useState<Probe<unknown[]> | null>(null);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [tab, setTab] = useState<Tab>("ALL");
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ reference: "", objet: "", nature: "TRAVAUX", procedure: "APPEL_OFFRES", status: "PROGRAMME", montantEstime: "" });

  const load = useCallback(() => {
    listMarches(q)
      .then((r) => {
        setRows(r);
        setError(null);
      })
      .catch((e) => setError(errorMessage(e)));
  }, [q]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    probeInvestorProjects()
      .then(setInvestors)
      .catch(() => setInvestors({ available: false, endpoint: "GET /projets-investisseurs" }));
  }, []);

  const shown = useMemo(
    () => (rows ?? []).filter((m) => (!status || m.status === status) && (tab === "ALL" || projectTypeOf(m) === tab)),
    [rows, status, tab],
  );

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest("/marches", { method: "POST", body: JSON.stringify(form) });
      setOpen(false);
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: "ALL", label: "Tous" },
    { id: "ENTREPRENEUR", label: "Entrepreneurs" },
    { id: "INVESTISSEUR", label: "Investisseurs" },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="flex flex-wrap items-center gap-1 border-b" role="tablist" aria-label="Type de projet">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === t.id ? "border-afi-deep font-semibold text-afi-deep" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher (référence, objet)…" className={`${field} max-w-sm`} aria-label="Rechercher" />
        <select value={status} onChange={(e) => setStatus(e.target.value)} className={`${field} w-auto`} aria-label="Filtrer par statut">
          <option value="">Tous les statuts</option>
          {Object.entries(STATUS_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        {user && WRITERS.includes(user.role) && tab !== "INVESTISSEUR" && (
          <button onClick={() => setOpen(!open)} className="ms-auto flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground">
            <Plus className="h-4 w-4" /> Saisir un marché
          </button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Projets entrepreneur : marchés attribués à une entreprise, saisis par les services habilités. Majed ne crée ni ne modifie aucun projet de lui-même.
      </p>
      {error && <ErrorNote message={error} />}

      {open && (
        <form onSubmit={create} className="grid gap-3 rounded-lg border bg-white p-4 sm:grid-cols-3">
          <input required placeholder="Référence" value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} className={field} />
          <input required placeholder="Objet" value={form.objet} onChange={(e) => setForm({ ...form, objet: e.target.value })} className={`${field} sm:col-span-2`} dir="auto" />
          <select value={form.nature} onChange={(e) => setForm({ ...form, nature: e.target.value })} className={field}>
            {["TRAVAUX", "FOURNITURES", "SERVICES", "ETUDES"].map((n) => <option key={n}>{n}</option>)}
          </select>
          <select value={form.procedure} onChange={(e) => setForm({ ...form, procedure: e.target.value })} className={field}>
            {["APPEL_OFFRES", "PROCEDURE_SIMPLIFIEE", "CONSULTATION", "NEGOCIATION", "AUTRE"].map((n) => <option key={n}>{n}</option>)}
          </select>
          <input placeholder="Montant estimé TTC (DT)" value={form.montantEstime} onChange={(e) => setForm({ ...form, montantEstime: e.target.value })} className={field} />
          <button className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground sm:col-span-3">Enregistrer</button>
        </form>
      )}

      {tab !== "ENTREPRENEUR" && investors && !investors.available && (
        <PendingBackend title="Projets investisseurs (terrain industriel, engagements)" endpoint={investors.endpoint}>
          Le backend ne gère aujourd&apos;hui que des marchés (projets entrepreneur). Les engagements et jalons d&apos;un dossier investisseur ne
          sont jamais repris de ceux d&apos;un marché.
        </PendingBackend>
      )}

      {tab === "INVESTISSEUR" ? null : !rows ? (
        <Loading />
      ) : shown.length === 0 ? (
        <Empty>Aucun projet dans votre périmètre pour ces critères.</Empty>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-white">
          <table className="w-full text-sm">
            <thead className="bg-muted text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-start font-medium">Référence</th>
                <th className="px-3 py-2 text-start font-medium">Type</th>
                <th className="px-3 py-2 text-start font-medium">Objet</th>
                <th className="px-3 py-2 text-start font-medium">Titulaire</th>
                <th className="px-3 py-2 text-start font-medium">Statut</th>
                <th className="px-3 py-2 text-end font-medium">Avancement</th>
                <th className="px-3 py-2 text-end font-medium">Montant</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {shown.map((m) => (
                <tr key={m.id} className="hover:bg-afi-mist/30">
                  <td className="px-3 py-2">
                    <Link href={`/marches/${m.id}`} className="font-medium text-afi-ocean hover:underline">{m.reference}</Link>
                    {m.isDemo && <span className="ms-1"><Tag tone="warn">démo</Tag></span>}
                    {m.confidential && <span className="ms-1"><Tag>confidentiel</Tag></span>}
                  </td>
                  <td className="px-3 py-2 text-xs">{PROJECT_TYPE_LABELS[projectTypeOf(m)]}</td>
                  <td className="max-w-md px-3 py-2" dir="auto">{m.objet}</td>
                  <td className="px-3 py-2 text-xs">{m.titulaire ?? "—"}</td>
                  <td className="px-3 py-2 text-xs">{STATUS_LABELS[m.status] ?? m.status}</td>
                  <td className="px-3 py-2 text-end text-xs">{m.avancementPhysique != null ? `${m.avancementPhysique} %` : "—"}</td>
                  <td className="px-3 py-2 text-end text-xs">{amount(m.montantContrat ?? m.montantEstime)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
