"use client";

import { useCallback, useEffect, useState } from "react";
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

export default function DocumentsPage() {
  const { user } = useSession();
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

      {isAdmin && <UploadForm onUploaded={load} />}

      {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-destructive">{error}</p>}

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
            ) : documents.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">
                  La base documentaire est vide.{" "}
                  {isAdmin ? "Importez le décret et les notes internes pour commencer." : "Contactez l'administrateur juridique."}
                </td>
              </tr>
            ) : (
              documents.map((doc) => (
                <tr key={doc.id} className="border-t align-top">
                  <td className="px-3 py-2.5">
                    <p className="font-medium" dir="auto">{doc.title || doc.name}</p>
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
    </div>
  );
}
