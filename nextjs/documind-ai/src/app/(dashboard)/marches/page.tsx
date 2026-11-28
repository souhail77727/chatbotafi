"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { apiRequest, errorMessage } from "@/lib/api";
import { useSession } from "@/components/providers/SessionProvider";

interface MarcheRow {
  id: number;
  reference: string;
  objet: string;
  nature: string;
  procedure: string;
  status: string;
  montantContrat: number | null;
  montantEstime: number | null;
  isDemo: boolean;
  _count: { ordres: number; decomptes: number; garanties: number; avenants: number };
}

const field = "w-full rounded-md border bg-white px-2.5 py-1.5 text-sm outline-none focus:ring-2 focus:ring-ring";
const WRITERS = ["ADMIN", "MARCHES", "EXECUTION"];

export default function MarchesPage() {
  const { user } = useSession();
  const [rows, setRows] = useState<MarcheRow[] | null>(null);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ reference: "", objet: "", nature: "TRAVAUX", procedure: "APPEL_OFFRES", status: "PROGRAMME", montantEstime: "" });

  const load = useCallback(() => {
    apiRequest<MarcheRow[]>(`/marches${q ? `?q=${encodeURIComponent(q)}` : ""}`)
      .then(setRows)
      .catch((e) => setError(errorMessage(e)));
  }, [q]);

  useEffect(() => {
    load();
  }, [load]);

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

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher (référence, objet)…" className={`${field} max-w-sm`} />
        {user && WRITERS.includes(user.role) && (
          <button onClick={() => setOpen(!open)} className="flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground">
            <Plus className="h-4 w-4" /> Saisir un marché
          </button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Données saisies par les services habilités. Majed ne crée ni ne modifie aucun marché de lui-même ; il calcule à partir de ces données.
      </p>
      {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-destructive">{error}</p>}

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

      {!rows ? (
        <p className="text-sm text-muted-foreground">Chargement…</p>
      ) : rows.length === 0 ? (
        <p className="rounded-lg border bg-white p-4 text-sm text-muted-foreground">Aucun marché dans votre périmètre.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-white">
          <table className="w-full text-sm">
            <thead className="bg-muted text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-start">Référence</th>
                <th className="px-3 py-2 text-start">Objet</th>
                <th className="px-3 py-2 text-start">Nature / procédure</th>
                <th className="px-3 py-2 text-start">Statut</th>
                <th className="px-3 py-2 text-end">Montant</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((m) => (
                <tr key={m.id} className="hover:bg-afi-mist/30">
                  <td className="px-3 py-2">
                    <Link href={`/marches/${m.id}`} className="font-medium text-afi-ocean underline">{m.reference}</Link>
                    {m.isDemo && <span className="ms-1 rounded bg-amber-50 px-1 text-[10px] text-afi-warm-text">démo</span>}
                  </td>
                  <td className="px-3 py-2" dir="auto">{m.objet}</td>
                  <td className="px-3 py-2 text-xs">{m.nature} · {m.procedure}</td>
                  <td className="px-3 py-2 text-xs">{m.status}</td>
                  <td className="px-3 py-2 text-end">{(m.montantContrat ?? m.montantEstime)?.toLocaleString("fr-FR") ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
