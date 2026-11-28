"use client";

import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { apiRequest, errorMessage } from "@/lib/api";
import { ASSISTANT_SCOPES, LEGAL_STATUS_LABELS, SOURCE_TYPE_LABELS } from "@/lib/types";

const field = "w-full rounded-md border bg-white px-2.5 py-1.5 text-sm outline-none focus:ring-2 focus:ring-ring";

/** Admin form: file + the source metadata required by the cahier des charges (BF17). */
export default function UploadForm({ onUploaded }: { onUploaded: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [meta, setMeta] = useState({
    title: "",
    sourceType: "DEMONSTRATION",
    legalStatus: "NON_CONFIRME",
    reference: "",
    issuer: "",
    version: "",
    publishedAt: "",
    effectiveAt: "",
    sourceUrl: "",
    product: "Général",
  });

  const set = (key: keyof typeof meta) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setMeta((m) => ({ ...m, [key]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    const form = new FormData();
    form.append("file", file);
    Object.entries(meta).forEach(([k, v]) => form.append(k, v));
    try {
      const res = await apiRequest<{ chunksCreated: number }>("/documents/upload", { method: "POST", body: form });
      setSuccess(`Document indexé : ${res.chunksCreated} passages ajoutés à la base.`);
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
      onUploaded();
    } catch (err) {
      setError(errorMessage(err));
      onUploaded();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="rounded-lg border bg-white p-4">
      <h2 className="font-semibold text-afi-deep">Ajouter un document à la base</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        PDF (texte), DOCX, TXT ou MD — 25 Mo max. Les documents numérisés sans couche texte ne sont pas encore pris en
        charge (OCR).
      </p>

      <div className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        <label className="text-xs font-medium md:col-span-2 lg:col-span-3">
          Fichier
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.docx,.txt,.md"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="mt-1 block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-afi-mist file:px-3 file:py-1.5 file:text-afi-deep"
            required
          />
        </label>
        <label className="text-xs font-medium lg:col-span-2">
          Intitulé
          <input className={field} value={meta.title} onChange={set("title")} placeholder="Ex. Décret n° 2014-1039 du 13 mars 2014" />
        </label>
        <label className="text-xs font-medium">
          Type de source
          <select className={field} value={meta.sourceType} onChange={set("sourceType")}>
            {Object.entries(SOURCE_TYPE_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium">
          Statut
          <select className={field} value={meta.legalStatus} onChange={set("legalStatus")}>
            {Object.entries(LEGAL_STATUS_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium">
          Référence
          <input className={field} value={meta.reference} onChange={set("reference")} placeholder="JORT n° 22 du 18/03/2014" />
        </label>
        <label className="text-xs font-medium">
          Organisme émetteur
          <input className={field} value={meta.issuer} onChange={set("issuer")} placeholder="Présidence du Gouvernement" />
        </label>
        <label className="text-xs font-medium">
          Date de publication
          <input type="date" className={field} value={meta.publishedAt} onChange={set("publishedAt")} />
        </label>
        <label className="text-xs font-medium">
          Date d&apos;entrée en vigueur
          <input type="date" className={field} value={meta.effectiveAt} onChange={set("effectiveAt")} />
        </label>
        <label className="text-xs font-medium">
          Version
          <input className={field} value={meta.version} onChange={set("version")} placeholder="Texte initial / consolidé…" />
        </label>
        <label className="text-xs font-medium">
          Assistant concerné
          <select className={field} value={meta.product} onChange={set("product")}>
            {ASSISTANT_SCOPES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium lg:col-span-2">
          Lien officiel
          <input type="url" className={field} value={meta.sourceUrl} onChange={set("sourceUrl")} placeholder="https://…" />
        </label>
      </div>

      {error && <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-destructive">{error}</p>}
      {success && <p className="mt-3 rounded-md bg-afi-sage px-3 py-2 text-sm text-afi-green-text">{success}</p>}

      <button
        type="submit"
        disabled={!file || busy}
        className="mt-4 inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-afi-ocean disabled:opacity-50"
      >
        <Upload className="h-4 w-4" />
        {busy ? "Extraction, découpage et indexation en cours…" : "Importer et indexer"}
      </button>
    </form>
  );
}
