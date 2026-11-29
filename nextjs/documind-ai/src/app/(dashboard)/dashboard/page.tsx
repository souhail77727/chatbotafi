"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, MessageSquare } from "lucide-react";
import SourceTypeBadge from "@/components/documents/SourceTypeBadge";
import AlertItem from "@/components/operations/AlertItem";
import { Empty, ErrorNote, Loading, PendingBackend, Section, SectionLink, Stat, Tag } from "@/components/ui/states";
import { apiRequest, errorMessage } from "@/lib/api";
import { useSession } from "@/components/providers/SessionProvider";
import { useChat } from "@/components/layout/MainLayout";
import { ROLE_LABELS } from "@/lib/types";
import {
  dateTime,
  day,
  daysLabel,
  listAlerts,
  listDeadlines,
  listMarches,
  probeDeclarations,
  probeEscalatedAlerts,
  type BackendAlert,
  type Declaration,
  type DeadlinesResponse,
  type MarcheRow,
  type Probe,
} from "@/lib/operations";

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
  chatId: number;
  question: string;
  noSource: boolean;
  createdAt: string;
}
interface AuditEntry {
  id: number;
  action: string;
  outcome: string;
  resource: string | null;
  resourceId: string | null;
  createdAt: string;
  user: { id: number; name: string } | null;
}

/** A settled request: value, or the error message it failed with. */
type Res<T> = { ok: true; value: T } | { ok: false; error: string } | null;

async function settle<T>(p: Promise<T>): Promise<Res<T>> {
  try {
    return { ok: true, value: await p };
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
}

function Block<T>({ res, children }: { res: Res<T>; children: (v: T) => React.ReactNode }) {
  if (!res) return <Loading />;
  if (!res.ok) return <ErrorNote message={res.error} />;
  return <>{children(res.value)}</>;
}

const OPS = ["ADMIN", "DIRECTION", "MARCHES", "EXECUTION", "FINANCE"];

export default function DashboardPage() {
  const { user } = useSession();
  const { loadChat } = useChat();
  const router = useRouter();
  const ops = !!user && OPS.includes(user.role);
  const isAdmin = user?.role === "ADMIN";

  const [docs, setDocs] = useState<Res<DocStats>>(null);
  const [chat, setChat] = useState<Res<ChatStats>>(null);
  const [recent, setRecent] = useState<Res<RecentTurn[]>>(null);
  const [marches, setMarches] = useState<Res<MarcheRow[]>>(null);
  const [alerts, setAlerts] = useState<Res<BackendAlert[]>>(null);
  const [deadlines, setDeadlines] = useState<Res<DeadlinesResponse>>(null);
  const [declarations, setDeclarations] = useState<Res<Probe<Declaration[]>>>(null);
  const [escalated, setEscalated] = useState<Res<Probe<BackendAlert[]>>>(null);
  const [activity, setActivity] = useState<Res<AuditEntry[]>>(null);
  const [ask, setAsk] = useState("");

  useEffect(() => {
    let cancelled = false;
    const run = <T,>(p: Promise<T>, set: (r: Res<T>) => void) => settle(p).then((r) => !cancelled && set(r));
    run(apiRequest<DocStats>("/documents/stats"), setDocs);
    run(apiRequest<ChatStats>("/chat/stats"), setChat);
    run(apiRequest<RecentTurn[]>("/chat/history"), setRecent);
    if (ops) {
      run(listMarches(), setMarches);
      run(listAlerts(), setAlerts);
      run(listDeadlines(30), setDeadlines);
      run(probeDeclarations(8), setDeclarations);
      run(probeEscalatedAlerts(), setEscalated);
    }
    if (isAdmin) run(apiRequest<AuditEntry[]>("/audit/logs?take=8"), setActivity);
    return () => {
      cancelled = true;
    };
  }, [ops, isAdmin]);

  function askMajed(e: React.FormEvent) {
    e.preventDefault();
    const q = ask.trim();
    router.push(q ? `/chat?q=${encodeURIComponent(q)}` : "/chat");
  }

  const openAlerts = alerts?.ok ? alerts.value.filter((a) => a.status === "OPEN") : [];
  const critical = openAlerts.filter((a) => a.severity === "CRITIQUE").length;

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">{user ? ROLE_LABELS[user.role] : ""}</p>
          <h2 className="text-xl font-bold text-afi-deep">Bonjour {user?.name}</h2>
        </div>
        <form onSubmit={askMajed} className="flex w-full max-w-lg items-center gap-2">
          <input
            value={ask}
            onChange={(e) => setAsk(e.target.value)}
            dir="auto"
            placeholder="Demander à Majed (français, العربية, tounsi)…"
            className="w-full rounded-md border bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
            aria-label="Question pour Majed"
          />
          <button className="flex shrink-0 items-center gap-1 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground hover:bg-afi-ocean">
            <MessageSquare className="h-4 w-4" /> Majed
          </button>
        </form>
      </div>

      {/* Key figures: all values come from the backend. */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {ops ? (
          <>
            <Stat
              label="Projets accessibles"
              value={marches?.ok ? marches.value.length : marches ? "—" : "…"}
              hint={marches?.ok && marches.value.some((m) => m.isDemo) ? "dont projets de démonstration" : "dans votre périmètre"}
              href="/marches"
            />
            <Stat label="Alertes ouvertes" value={alerts?.ok ? openAlerts.length : alerts ? "—" : "…"} hint={`${critical} critique(s)`} href="/alertes" />
            <Stat
              label="Échéances sous 30 jours"
              value={deadlines?.ok ? deadlines.value.items.filter((d) => d.daysLeft >= 0).length : deadlines ? "—" : "…"}
              hint="calculées par le moteur de règles"
              href="/alertes"
            />
          </>
        ) : (
          <>
            <Stat label="Questions posées" value={chat?.ok ? chat.value.conversations : "…"} href="/chat" />
            <Stat label="Conversations" value={chat?.ok ? chat.value.chats : "…"} />
            <Stat label="Sans source trouvée" value={chat?.ok ? chat.value.unanswered : "…"} hint="lacunes possibles de la base" />
          </>
        )}
        <Stat
          label="Documents de la base"
          value={docs?.ok ? docs.value.totalDocuments : docs ? "—" : "…"}
          hint={docs?.ok ? `${docs.value.readyDocuments} indexés · ${docs.value.validatedDocuments} validés AFI` : undefined}
          href="/documents"
        />
      </div>

      {ops && (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <Section title="Alertes actives" action={<SectionLink href="/alertes">Toutes les alertes</SectionLink>}>
              <Block res={alerts}>
                {(list) =>
                  list.length === 0 ? (
                    <Empty>Aucune alerte ouverte dans votre périmètre.</Empty>
                  ) : (
                    <ul className="space-y-2">
                      {list.slice(0, 5).map((a) => (
                        <AlertItem key={a.id} alert={a} compact />
                      ))}
                    </ul>
                  )
                }
              </Block>
            </Section>

            <Section title="Échéances à venir (30 jours)" action={<SectionLink href="/marches">Projets</SectionLink>}>
              <Block res={deadlines}>
                {(d) =>
                  d.items.length === 0 ? (
                    <Empty>Aucune échéance calculée sur cet horizon.</Empty>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="text-xs text-muted-foreground">
                          <tr className="border-b">
                            <th className="py-1.5 text-start font-medium">Projet</th>
                            <th className="py-1.5 text-start font-medium">Échéance</th>
                            <th className="py-1.5 text-start font-medium">Date</th>
                            <th className="py-1.5 text-end font-medium">Délai</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {d.items.slice(0, 8).map((i) => (
                            <tr key={`${i.marcheId}-${i.type}-${i.dueDate}`}>
                              <td className="py-1.5">
                                <Link href={`/marches/${i.marcheId}`} className="font-medium text-afi-ocean hover:underline">
                                  {i.reference}
                                </Link>
                              </td>
                              <td className="py-1.5" title={i.basis}>{i.label}</td>
                              <td className="py-1.5">{day(i.dueDate)}</td>
                              <td className={`py-1.5 text-end ${i.daysLeft < 0 ? "text-destructive" : i.daysLeft <= 5 ? "text-afi-warm-text" : ""}`}>
                                {daysLabel(i.daysLeft)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <p className="mt-2 text-[11px] text-muted-foreground">Au {day(d.asOf)} · calcul backend (OS, délais, suspensions, articles du décret).</p>
                    </div>
                  )
                }
              </Block>
            </Section>

            <Section title="Déclarations récentes de travaux réalisés" action={<SectionLink href="/declarations">Historique</SectionLink>}>
              <Block res={declarations}>
                {(p) =>
                  !p.available ? (
                    <PendingBackend title="Déclarations partagées" endpoint={p.endpoint} />
                  ) : p.data.length === 0 ? (
                    <Empty>Aucune déclaration enregistrée.</Empty>
                  ) : (
                    <ul className="divide-y text-sm">
                      {p.data.map((d) => (
                        <li key={d.id} className="py-2">
                          <Link href={`/marches/${d.projectId}`} className="font-medium text-afi-ocean hover:underline">{d.projectReference}</Link>{" "}
                          · {d.milestoneLabel ?? "jalon non précisé"}
                          <p className="text-xs text-muted-foreground">
                            {d.declaredBy.name} · constaté le {day(d.observedAt)} · enregistré {dateTime(d.createdAt)}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )
                }
              </Block>
            </Section>
          </div>

          <div className="space-y-4">
            <Section title="Retards escaladés (T+5) — tableau commun">
              <Block res={escalated}>
                {(p) =>
                  !p.available ? (
                    <PendingBackend title="Escalade T+5" endpoint={p.endpoint}>
                      Les alertes actuelles sont filtrées par périmètre ; l&apos;escalade de visibilité à tous les agents doit être décidée par le backend.
                    </PendingBackend>
                  ) : p.data.length === 0 ? (
                    <Empty>Aucun retard escaladé.</Empty>
                  ) : (
                    <ul className="space-y-2">
                      {p.data.map((a) => (
                        <AlertItem key={a.id} alert={a} compact />
                      ))}
                    </ul>
                  )
                }
              </Block>
            </Section>

            {isAdmin && (
              <Section title="Activité récente" action={<SectionLink href="/logs">Journal d&apos;audit</SectionLink>}>
                <Block res={activity}>
                  {(list) =>
                    list.length === 0 ? (
                      <Empty>Aucune activité journalisée.</Empty>
                    ) : (
                      <ul className="space-y-1.5 text-xs">
                        {list.map((l) => (
                          <li key={l.id} className="flex items-start justify-between gap-2">
                            <span>
                              <span className="font-medium">{l.action.replace(/_/g, " ").toLowerCase()}</span>
                              {l.user ? ` · ${l.user.name}` : ""}
                              {l.outcome !== "ALLOWED" && <Tag tone="warn">{l.outcome}</Tag>}
                            </span>
                            <span className="shrink-0 text-muted-foreground">{dateTime(l.createdAt)}</span>
                          </li>
                        ))}
                      </ul>
                    )
                  }
                </Block>
              </Section>
            )}

            <Section title="Base documentaire" action={<SectionLink href="/documents">Ouvrir</SectionLink>}>
              <Block res={docs}>
                {(d) => (
                  <div className="space-y-1.5 text-xs">
                    <p>{d.chunks} passages indexés · index vectoriel {d.vectorStore.ok ? `${d.vectorStore.points ?? 0} points` : "indisponible"}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(d.documentsBySourceType).map(([type, count]) => (
                        <span key={type} className="inline-flex items-center gap-1">
                          <SourceTypeBadge type={type} /> {count}
                        </span>
                      ))}
                    </div>
                    {d.failedDocuments > 0 && <p className="text-destructive">{d.failedDocuments} document(s) en échec d&apos;indexation.</p>}
                  </div>
                )}
              </Block>
            </Section>
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Mes dernières questions à Majed" action={<SectionLink href="/chat">Nouvelle question</SectionLink>}>
          <Block res={recent}>
            {(list) =>
              list.length === 0 ? (
                <Empty>Aucune question pour le moment.</Empty>
              ) : (
                <ul className="divide-y text-sm">
                  {list.map((t) => (
                    <li key={t.id}>
                      <button onClick={() => loadChat(t.chatId)} className="flex w-full items-center justify-between gap-3 py-2 text-start hover:text-afi-ocean">
                        <span dir="auto" className="truncate">{t.question}</span>
                        <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                          {t.noSource && <Tag tone="warn">sans source</Tag>}
                          {dateTime(t.createdAt)}
                          <ArrowRight className="h-3 w-3 rtl:rotate-180" />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )
            }
          </Block>
        </Section>

        <Section title={`Utilisation de Majed (${isAdmin ? "tous utilisateurs" : "mes échanges"})`}>
          <Block res={chat}>
            {(c) => (
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div><dt className="text-xs text-muted-foreground">Questions posées</dt><dd className="text-lg font-semibold">{c.conversations}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Conversations</dt><dd className="text-lg font-semibold">{c.chats}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Sans source trouvée</dt><dd className="text-lg font-semibold">{c.unanswered}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Réponses signalées</dt><dd className="text-lg font-semibold">{c.flagged}</dd></div>
              </dl>
            )}
          </Block>
        </Section>
      </div>
    </div>
  );
}
