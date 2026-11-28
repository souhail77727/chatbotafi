"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Database, FileCheck2, FileText, Flag, MessageSquare, SearchX } from "lucide-react";
import StatsCard from "@/components/dashboard/StatsCard";
import SourceTypeBadge from "@/components/documents/SourceTypeBadge";
import { apiRequest, errorMessage } from "@/lib/api";
import { useSession } from "@/components/providers/SessionProvider";

interface DocStats {
  totalDocuments: number;
  readyDocuments: number;
  failedDocuments: number;
  validatedDocuments: number;
  chunks: number;
  documentsBySourceType: Record<string, number>;
  vectorStore: { ok: boolean; collection: string; points?: number };
}

interface ChatStats {
  conversations: number;
  chats: number;
  flagged: number;
  unanswered: number;
}

interface RecentTurn {
  id: number;
  question: string;
  noSource: boolean;
  createdAt: string;
}

export default function DashboardPage() {
  const { user } = useSession();
  const [docs, setDocs] = useState<DocStats | null>(null);
  const [chat, setChat] = useState<ChatStats | null>(null);
  const [recent, setRecent] = useState<RecentTurn[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiRequest<DocStats>("/documents/stats"),
      apiRequest<ChatStats>("/chat/stats"),
      apiRequest<RecentTurn[]>("/chat/history"),
    ])
      .then(([d, c, r]) => {
        setDocs(d);
        setChat(c);
        setRecent(r);
      })
      .catch((err) => setError(errorMessage(err)));
  }, []);

  if (error) return <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-destructive">{error}</p>;
  if (!docs || !chat) return <p className="text-sm text-muted-foreground">Chargement…</p>;

  const scope = user?.role === "ADMIN" ? "tous utilisateurs" : "mes échanges";

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Base documentaire</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatsCard title="Documents" value={docs.totalDocuments} hint={`${docs.readyDocuments} indexés, ${docs.failedDocuments} en échec`} icon={FileText} />
          <StatsCard title="Documents validés AFI" value={docs.validatedDocuments} hint="Validation par l'administrateur juridique" icon={FileCheck2} />
          <StatsCard title="Passages indexés" value={docs.chunks} hint="Découpage par article" icon={Database} />
          <StatsCard
            title="Index vectoriel (Qdrant)"
            value={docs.vectorStore.ok ? docs.vectorStore.points ?? 0 : "Indisponible"}
            hint={`Collection ${docs.vectorStore.collection}`}
            icon={Database}
          />
        </div>
        {Object.keys(docs.documentsBySourceType).length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            Répartition :
            {Object.entries(docs.documentsBySourceType).map(([type, count]) => (
              <span key={type} className="inline-flex items-center gap-1">
                <SourceTypeBadge type={type} /> {count}
              </span>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Utilisation ({scope})</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatsCard title="Questions posées" value={chat.conversations} icon={MessageSquare} />
          <StatsCard title="Conversations" value={chat.chats} icon={MessageSquare} />
          <StatsCard title="Sans source trouvée" value={chat.unanswered} hint="Lacunes possibles de la base" icon={SearchX} />
          <StatsCard title="Réponses signalées" value={chat.flagged} hint="À vérifier et corriger" icon={Flag} />
        </div>
      </section>

      <section className="rounded-lg border bg-white p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-afi-deep">Mes dernières questions</h2>
          <Link href="/chat" className="text-sm text-afi-ocean underline">Poser une question</Link>
        </div>
        {recent.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">Aucune question pour le moment.</p>
        ) : (
          <ul className="mt-3 divide-y text-sm">
            {recent.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 py-2">
                <span dir="auto" className="truncate">{t.question}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {t.noSource && <span className="mr-2 text-afi-warm-text">sans source</span>}
                  {new Date(t.createdAt).toLocaleString("fr-FR")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
