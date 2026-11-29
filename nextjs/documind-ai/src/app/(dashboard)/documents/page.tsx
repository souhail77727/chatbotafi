"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PendingBackend } from "@/components/ui/states";
import { CheckCircle2, ExternalLink, RefreshCw, Trash2 } from "lucide-react";
import { apiRequest, errorMessage } from "@/lib/api";
import { useSession } from "@/components/providers/SessionProvider";
import UploadForm from "@/components/documents/UploadForm";
import StatusBadge from "@/components/documents/StatusBadge";
import SourceTypeBadge from "@/components/documents/SourceTypeBadge";
import { LEGAL_STATUS_LABELS, type KnowledgeDocument } from "@/lib/types";

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleDateString("fr-FR") : "—";
}

// Sections of the knowledge base, mapped to the backend sourceType.
const SECTIONS: { id: string; label: string; types?: string[] }[] = [
  { id: "ALL", label: "Tous les documents" },
  { id: "REGLEMENTAIRE", label: "Lois et règlements", types: ["REGLEMENTAIRE"] },
  { id: "CONTRACTUEL", label: "Documents contractuels", types: ["CONTRACTUEL"] },
  { id: "INTERNE_AFI", label: "Documents internes AFI", types: ["INTERNE_AFI", "DOCTRINE_ONMP"] },
  { id: "AO", label: "Appels d'offres" },
  { id: "EXCEL", label: "Jeux de données Excel" },
  { id: "DEMONSTRATION", label: "Démonstration", types: ["DEMONSTRATION"] },
];

export default function DocumentsPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Chargement…</p>}>
      <DocumentsWorkspace />
    </Suspense>
  );
}

function DocumentsWorkspace() {
  const { user } = useSession();
  const params = useSearchParams();
  const [section, setSection] = useState(SECTIONS.some((x) => x.id === params.get("type")) ? params.get("type")! : "ALL");
  const [q, setQ] = useState("");
  const [indexing, setIndexing] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);
  const isAdmin = user?.role === "ADMIN";
  const [documents, setDocuments] = useState<KnowledgeDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      setDocuments(await apiRequest<KnowledgeDocument[]>("/documents"));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    apiRequest<KnowledgeDocument[]>("/documents")
      .then((data) => !cancelled && setDocuments(data))
      .catch((err) => !cancelled && setError(errorMessage(err)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  // While a document is being indexed, poll its processing status.
  const processing = documents.some((d) => d.status === "Processing");
  useEffect(() => {
    if (!processing) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [processing, load]);

  const current = SECTIONS.find((x) => x.id === section)!;
  const listed = section === "ALL" || !!current.types;
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return documents.filter(
      (d) =>
        (section === "ALL" || (current.types ?? []).includes(d.sourceType)) &&
        (!indexing || d.status === indexing) &&
        (!needle || [d.name, d.title, d.reference, d.issuer].some((v) => v?.toLowerCase().includes(needle))),
    );
  }, [documents, section, current, indexing, q]);

  async function action(id: number, fn: () => Promise<unknown>) {
    setBusyId(id);
    try {
      await fn();
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <p className="text-sm text-muted-foreground">
        Référentiel documentaire interrogé par l&apos;assistant. Chaque document est qualifié (type de source, statut,
        version) ; seuls les documents validés par un administrateur juridique sont présentés comme officiels.
      </p>

      {isAdmin ? (
        <UploadForm onUploaded={load} />
      ) : (
        <p className="rounded-md border bg-white px-3 py-2 text-xs text-muted-foreground">
          Consultation en lecture seule. Seul l&apos;administrateur (Super Admin) peut ajouter, remplacer ou mettre à jour les sources
          officielles ; le backend refuse ces actions aux autres rôles.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-1 border-b" role="tablist" aria-label="Sections de la base">
        {SECTIONS.map((x) => (
          <button
            key={x.id}
            role="tab"
            aria-selected={section === x.id}
            onClick={() => setSection(x.id)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${section === x.id ? "border-afi-deep font-semibold text-afi-deep" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          >
            {x.label}
            {x.types && <span className="ms-1 text-xs text-muted-foreground">({documents.filter((d) => x.types!.includes(d.sourceType)).length})</span>}
          </button>
        ))}
      </div>

      {section === "AO" && (
        <PendingBackend title="Appels d'offres et pièces associées" endpoint="GET /documents?category=APPEL_OFFRES">
          Le backend ne distingue pas encore les appels d&apos;offres comme catégorie de document (champ <code>sourceType</code> uniquement).
        </PendingBackend>
      )}
      {section === "EXCEL" && (
        <PendingBackend title="Import de fichiers Excel" endpoint="POST /documents/upload (xlsx)">
          L&apos;indexation n&apos;accepte que PDF, DOCX et texte. L&apos;import de marchés existe en JSON (<code>POST /marches/import</code>,
          administrateur) mais aucun convertisseur Excel n&apos;est exposé.
        </PendingBackend>
      )}

      {listed && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Rechercher (titre, référence, émetteur)…"
            className="w-72 rounded-md border bg-white px-2.5 py-1.5 text-sm outline-none focus:ring-2 focus:ring-ring"
            aria-label="Rechercher un document"
          />
          <select value={indexing} onChange={(e) => setIndexing(e.target.value)} className="rounded-md border bg-white px-2.5 py-1.5 text-sm" aria-label="Statut d'indexation">
            <option value="">Tous statuts d&apos;indexation</option>
            <option value="Ready">Indexé</option>
            <option value="Processing">En cours</option>
            <option value="Failed">Échec</option>
          </select>
          {processing && <span className="text-xs text-muted-foreground">Indexation en cours, actualisation automatique…</span>}
        </div>
      )}

      {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-destructive">{error}</p>}

      {listed && (
      <div className="overflow-x-auto rounded-lg border bg-white">
        <table className="w-full text-sm">
          <thead className="bg-afi-mist/60 text-left text-xs uppercase tracking-wide text-afi-deep">
            <tr>
              <th className="px-3 py-2">Document</th>
              <th className="px-3 py-2">Source</th>
              <th className="px-3 py-2">Statut juridique</th>
              <th className="px-3 py-2">Publication</th>
              <th className="px-3 py-2">Indexation</th>
              <th className="px-3 py-2">Validation</th>
              {isAdmin && <th className="px-3 py-2 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">Chargement…</td></tr>
            ) : shown.length === 0 && documents.length > 0 ? (
              <tr><td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">Aucun document pour ces critères.</td></tr>
            ) : documents.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">
                  La base documentaire est vide.{" "}
                  {isAdmin ? "Importez le décret et les notes internes pour commencer." : "Contactez l'administrateur juridique."}
                </td>
              </tr>
            ) : (
              shown.map((doc) => (
                <tr key={doc.id} className="border-t align-top">
                  <td className="px-3 py-2.5">
                    <button onClick={() => setOpenId(openId === doc.id ? null : doc.id)} className="text-start font-medium hover:text-afi-ocean" dir="auto" aria-expanded={openId === doc.id}>
                      {doc.title || doc.name}
                    </button>
                    <p className="text-xs text-muted-foreground">
                      {doc.reference ? `${doc.reference} · ` : ""}
                      {doc.version ? `${doc.version} · ` : ""}
                      {doc.product}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {doc.name} · {(doc.size / 1024).toFixed(0)} Ko
                      {doc.sourceUrl && (
                        <a href={doc.sourceUrl} target="_blank" rel="noopener noreferrer" className="ml-2 inline-flex items-center gap-0.5 text-afi-ocean underline">
                          lien <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </p>
                    {openId === doc.id && (
                      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-0.5 rounded-md bg-muted/60 p-2 text-[11px]">
                        <dt className="text-muted-foreground">Émetteur</dt><dd>{doc.issuer ?? "—"}</dd>
                        <dt className="text-muted-foreground">Entrée en vigueur</dt><dd>{formatDate(doc.effectiveAt)}</dd>
                        <dt className="text-muted-foreground">Version</dt><dd>{doc.version ?? "—"}</dd>
                        <dt className="text-muted-foreground">Importé le</dt><dd>{formatDate(doc.createdAt)}{doc.uploadedBy ? ` par ${doc.uploadedBy.name}` : ""}</dd>
                        <dt className="text-muted-foreground">Format</dt><dd>{doc.type}</dd>
                        <dt className="text-muted-foreground">Historique des versions</dt>
                        <dd>non exposé par l&apos;API (<code>GET /documents/{doc.id}/versions</code> attendu)</dd>
                      </dl>
                    )}
                  </td>
                  <td className="px-3 py-2.5"><SourceTypeBadge type={doc.sourceType} /></td>
                  <td className="px-3 py-2.5 text-xs">{LEGAL_STATUS_LABELS[doc.legalStatus] ?? doc.legalStatus}</td>
                  <td className="px-3 py-2.5 text-xs">{formatDate(doc.publishedAt)}</td>
                  <td className="px-3 py-2.5">
                    <StatusBadge status={doc.status} />
                    <p className="mt-1 text-[11px] text-muted-foreground">{doc._count.chunks} passages</p>
                  </td>
                  <td className="px-3 py-2.5 text-xs">
                    {doc.validated ? (
                      <span className="inline-flex items-center gap-1 text-afi-green-text">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Validé {formatDate(doc.validatedAt)}
                      </span>
                    ) : (
                      <span className="text-afi-warm-text">Non validé</span>
                    )}
                  </td>
                  {isAdmin && (
                    <td className="px-3 py-2.5">
                      <div className="flex justify-end gap-1">
                        <button
                          disabled={busyId === doc.id}
                          onClick={() =>
                            action(doc.id, () =>
                              apiRequest(`/documents/${doc.id}/validate`, {
                                method: "POST",
                                body: JSON.stringify({ validated: !doc.validated }),
                              }),
                            )
                          }
                          className="rounded-md border px-2 py-1 text-xs hover:bg-muted disabled:opacity-50"
                        >
                          {doc.validated ? "Retirer la validation" : "Valider"}
                        </button>
                        <button
                          disabled={busyId === doc.id}
                          title="Réindexer"
                          onClick={() => action(doc.id, () => apiRequest(`/documents/${doc.id}/reindex`, { method: "POST" }))}
                          className="rounded-md border p-1.5 hover:bg-muted disabled:opacity-50"
                          aria-label="Réindexer"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${busyId === doc.id ? "animate-spin" : ""}`} />
                        </button>
                        <button
                          disabled={busyId === doc.id}
                          title="Supprimer"
                          onClick={() => {
                            if (confirm(`Supprimer « ${doc.title || doc.name} » de la base ? Ses passages seront retirés de Qdrant.`)) {
                              action(doc.id, () => apiRequest(`/documents/${doc.id}`, { method: "DELETE" }));
                            }
                          }}
                          className="rounded-md border p-1.5 text-destructive hover:bg-red-50 disabled:opacity-50"
                          aria-label="Supprimer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      )}
    </div>
  );
}
