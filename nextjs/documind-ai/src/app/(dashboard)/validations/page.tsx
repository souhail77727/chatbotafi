"use client";

import { useCallback, useEffect, useState } from "react";
import { apiRequest, errorMessage } from "@/lib/api";
import { useSession } from "@/components/providers/SessionProvider";

interface ValidationRequest {
  id: number;
  type: string;
  title: string;
  draft: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  comment: string | null;
  createdAt: string;
  decidedAt: string | null;
  requestedBy: { id: number; name: string } | null;
  decidedBy: { id: number; name: string } | null;
  marche: { id: number; reference: string } | null;
}

// Mirrors DECISION_ROLES in the backend (which is the real check).
const DECIDERS: Record<string, string[]> = {
  ATTRIBUTION: ["DIRECTION"],
  NOTIFICATION: ["DIRECTION"],
  APPROBATION: ["DIRECTION"],
  SIGNATURE: ["DIRECTION"],
  PAIEMENT: ["FINANCE", "DIRECTION"],
  DECOMPTE: ["FINANCE", "DIRECTION"],
  AVENANT: ["DIRECTION"],
  RECEPTION: ["EXECUTION", "DIRECTION"],
  RESILIATION: ["DIRECTION"],
  ELIMINATION: ["DIRECTION"],
  AUTRE: ["DIRECTION", "ADMIN"],
};

export default function ValidationsPage() {
  const { user } = useSession();
  const [items, setItems] = useState<ValidationRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [comments, setComments] = useState<Record<number, string>>({});

  const load = useCallback(() => {
    apiRequest<ValidationRequest[]>("/validations").then(setItems).catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function decide(id: number, decision: "APPROVED" | "REJECTED") {
    setError(null);
    try {
      await apiRequest(`/validations/${id}/decide`, {
        method: "POST",
        body: JSON.stringify({ decision, comment: comments[id] }),
      });
      load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <p className="text-sm text-muted-foreground">
        Les actions à effet juridique, financier ou administratif ne sont jamais exécutées par Majed. Une demande préparée ici est
        tranchée par une personne habilitée, autre que son auteur ; la décision est enregistrée et journalisée, sans déclencher
        de notification, de signature ni de paiement.
      </p>
      {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-destructive">{error}</p>}
      {!items ? (
        <p className="text-sm text-muted-foreground">Chargement…</p>
      ) : items.length === 0 ? (
        <p className="rounded-lg border bg-white p-4 text-sm text-muted-foreground">Aucune demande.</p>
      ) : (
        <ul className="space-y-3">
          {items.map((v) => {
            const canDecide =
              v.status === "PENDING" && !!user && (DECIDERS[v.type] ?? []).includes(user.role) && v.requestedBy?.id !== user.id;
            return (
              <li key={v.id} className="rounded-lg border bg-white p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold">{v.title}</p>
                  <span className="rounded bg-afi-mist px-1.5 py-0.5 text-xs">{v.type} · {v.status}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Demandé par {v.requestedBy?.name ?? "—"} le {new Date(v.createdAt).toLocaleString("fr-FR")}
                  {v.marche ? ` · ${v.marche.reference}` : ""}
                  {v.decidedBy ? ` · décidé par ${v.decidedBy.name}` : ""}
                </p>
                <pre className="mt-2 whitespace-pre-wrap rounded bg-muted p-2 text-xs" dir="auto">{v.draft}</pre>
                {v.comment && <p className="mt-1 text-xs">Commentaire : {v.comment}</p>}
                {canDecide && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <input
                      placeholder="Commentaire (facultatif)"
                      value={comments[v.id] ?? ""}
                      onChange={(e) => setComments({ ...comments, [v.id]: e.target.value })}
                      className="flex-1 rounded-md border px-2 py-1 text-xs"
                    />
                    <button onClick={() => decide(v.id, "APPROVED")} className="rounded-md bg-afi-green px-2.5 py-1 text-xs text-white">Valider</button>
                    <button onClick={() => decide(v.id, "REJECTED")} className="rounded-md border px-2.5 py-1 text-xs">Rejeter</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
