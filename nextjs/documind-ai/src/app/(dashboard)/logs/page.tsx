"use client";

import { useEffect, useState } from "react";
import { Flag } from "lucide-react";
import { apiRequest, errorMessage } from "@/lib/api";
import { useSession } from "@/components/providers/SessionProvider";
import SourceTypeBadge from "@/components/documents/SourceTypeBadge";
import type { ConversationTurn } from "@/lib/types";

/** Audit journal (section XI): questions, answers, sources and error reports. */
export default function LogsPage() {
  const { user } = useSession();
  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (user?.role !== "ADMIN") return;
    apiRequest<ConversationTurn[]>(`/chat/audit?flagged=${flaggedOnly}&take=200`)
      .then((data) => {
        setTurns(data);
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false));
  }, [flaggedOnly, user]);

  if (user?.role !== "ADMIN") {
    return <p className="text-sm text-muted-foreground">Le journal d&apos;audit est réservé aux administrateurs.</p>;
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Chaque question, réponse et source consultée est journalisée et horodatée.
        </p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={flaggedOnly} onChange={(e) => {
              setLoading(true);
              setFlaggedOnly(e.target.checked);
            }} />
          Réponses signalées uniquement
        </label>
      </div>

      {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-destructive">{error}</p>}

      <div className="rounded-lg border bg-white">
        {loading ? (
          <p className="p-6 text-center text-sm text-muted-foreground">Chargement…</p>
        ) : turns.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">Aucun échange à afficher.</p>
        ) : (
          <ul className="divide-y">
            {turns.map((t) => (
              <li key={t.id} className="px-4 py-3 text-sm">
                <button onClick={() => setOpenId(openId === t.id ? null : t.id)} className="w-full text-start">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>{new Date(t.createdAt).toLocaleString("fr-FR")}</span>
                    <span>· {t.user?.name ?? "Utilisateur supprimé"}</span>
                    <span>· {t.sources?.length ?? 0} source(s)</span>
                    {t.noSource && <span className="text-afi-warm-text">· sans source</span>}
                    {t.flagged && (
                      <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 text-afi-warm-text">
                        <Flag className="h-3 w-3" /> signalée
                      </span>
                    )}
                  </div>
                  <p dir="auto" className="mt-1 font-medium">{t.question}</p>
                </button>
                {openId === t.id && (
                  <div className="mt-2 space-y-2">
                    {t.feedback && (
                      <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-afi-warm-text">
                        Signalement : {t.feedback}
                      </p>
                    )}
                    <p dir="auto" className="whitespace-pre-wrap rounded-md bg-muted px-3 py-2 text-xs leading-5">{t.answer}</p>
                    {(t.sources ?? []).map((s) => (
                      <div key={`${t.id}-${s.key}`} className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-bold text-afi-deep">{s.key}</span>
                        <span>{s.title}</span>
                        {s.article && <span className="font-semibold">{s.article}</span>}
                        <SourceTypeBadge type={s.sourceType} />
                        <span className="text-muted-foreground">score {s.score}</span>
                      </div>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
