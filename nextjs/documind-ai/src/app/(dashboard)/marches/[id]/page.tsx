"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, FilePenLine, MessageSquare } from "lucide-react";
import { apiRequest, errorMessage } from "@/lib/api";
import { useSession } from "@/components/providers/SessionProvider";
import type { Calculation } from "@/lib/types";
import AlertItem from "@/components/operations/AlertItem";
import Timeline, { type TimelineEvent } from "@/components/operations/Timeline";
import { Empty, ErrorNote, Loading, PendingBackend, Section, Tag } from "@/components/ui/states";
import {
  amount as dt,
  day,
  daysLabel,
  DECLARERS,
  listAlerts,
  listDeadlines,
  probeMilestones,
  probeProjectDeclarations,
  PROJECT_TYPE_LABELS,
  type BackendAlert,
  type Declaration,
  type DeadlineItem,
  type Milestone,
  type Probe,
} from "@/lib/operations";

interface Detail {
  id: number;
  reference: string;
  objet: string;
  nature: string;
  procedure: string;
  status: string;
  direction: string | null;
  titulaire: string | null;
  montantContrat: number | null;
  montantEstime: number | null;
  delaiExecution: number | null;
  delaiUnite: string | null;
  delaiSource: string | null;
  penaliteTauxJournalier: number | null;
  penaliteSource: string | null;
  avancementPhysique: number | null;
  avancementPrevu: number | null;
  dateLancement: string | null;
  dateOuverture: string | null;
  dateNotification: string | null;
  confidential: boolean;
  isDemo: boolean;
  createdAt: string;
  ordres: { id: number; numero: string; type: string; date: string; jours: number | null; validated: boolean; objet?: string | null }[];
  decomptes: { id: number; numero: string; type: string; montant: number; status: string; dateDepot?: string | null; dateConstatation: string | null; datePaiement: string | null }[];
  garanties: { id: number; type: string; montant: number | null; dateEmission?: string | null; dateEcheance: string | null; status: string }[];
  avenants: { id: number; numero: string; objet: string; joursDelta: number | null; montantDelta: number | null; status: string; dateSignature?: string | null }[];
  receptions: { id: number; type: string; date: string; reserves?: string | null; pvRef?: string | null }[];
  situation: { endDate: string | null; delayDays: number | null; delayProvisional: boolean; missing: string[]; steps: string[] };
  risk: { code: string; detail: string }[];
  penalty: Calculation | null;
  penaltyMissing: string[];
}

const field = "rounded-md border bg-white px-2 py-1 text-xs";
const WRITERS = ["ADMIN", "MARCHES", "EXECUTION"];

const MILESTONE_STATUS: Record<Milestone["status"], { label: string; tone: "neutral" | "ok" | "warn" | "danger" | "info" }> = {
  A_VENIR: { label: "À venir", tone: "info" },
  DECLARE: { label: "Déclaré dans le délai", tone: "ok" },
  DECLARE_EN_RETARD: { label: "Déclaré après l'échéance", tone: "warn" },
  EN_RETARD: { label: "Non déclaré, échéance dépassée", tone: "danger" },
  SANS_ECHEANCE: { label: "Échéance non renseignée", tone: "neutral" },
};

function buildTimeline(m: Detail, alerts: BackendAlert[], declarations: Declaration[]): TimelineEvent[] {
  const ev: TimelineEvent[] = [{ date: m.createdAt, kind: "Projet", label: "Projet enregistré dans Majed", withTime: true }];
  if (m.dateLancement) ev.push({ date: m.dateLancement, kind: "Passation", label: "Lancement de la consultation" });
  if (m.dateOuverture) ev.push({ date: m.dateOuverture, kind: "Passation", label: "Ouverture des offres" });
  if (m.dateNotification) ev.push({ date: m.dateNotification, kind: "Passation", label: `Notification du marché${m.titulaire ? ` à ${m.titulaire}` : ""}` });
  for (const o of m.ordres)
    ev.push({ date: o.date, kind: "Ordre de service", label: `${o.numero} — ${o.type.toLowerCase()}${o.jours ? ` (+${o.jours} j)` : ""}`, detail: o.objet, tone: o.validated ? "neutral" : "warn" });
  for (const a of m.avenants)
    if (a.dateSignature) ev.push({ date: a.dateSignature, kind: "Avenant", label: `Avenant ${a.numero} (${a.status.toLowerCase()})`, detail: a.objet });
  for (const d of m.decomptes) {
    if (d.dateDepot) ev.push({ date: d.dateDepot, kind: "Décompte", label: `Décompte ${d.numero} déposé (${dt(d.montant)})` });
    if (d.dateConstatation) ev.push({ date: d.dateConstatation, kind: "Décompte", label: `Décompte ${d.numero} constaté` });
    if (d.datePaiement) ev.push({ date: d.datePaiement, kind: "Décompte", label: `Décompte ${d.numero} payé`, tone: "ok" });
  }
  for (const g of m.garanties) if (g.dateEmission) ev.push({ date: g.dateEmission, kind: "Garantie", label: `Garantie ${g.type.toLowerCase()} émise` });
  for (const r of m.receptions)
    ev.push({ date: r.date, kind: "Réception", label: `Réception ${r.type.toLowerCase()}${r.pvRef ? ` (PV ${r.pvRef})` : ""}`, detail: r.reserves, tone: "ok" });
  for (const d of declarations)
    ev.push({
      date: d.createdAt,
      kind: "Déclaration",
      label: `Travail déclaré réalisé : ${d.milestoneLabel ?? d.description}`,
      detail: `Constaté le ${day(d.observedAt)}${d.timing === "APRES_ECHEANCE" ? " — après l'échéance" : ""}`,
      by: d.declaredBy.name,
      tone: d.timing === "APRES_ECHEANCE" ? "warn" : "ok",
      withTime: true,
    });
  for (const a of alerts)
    ev.push({
      date: a.createdAt,
      kind: a.status === "RESOLVED" ? "Alerte résolue" : "Alerte",
      label: a.title,
      detail: a.message,
      tone: a.status === "RESOLVED" ? "neutral" : a.severity === "CRITIQUE" ? "danger" : "warn",
      withTime: true,
    });
  return ev;
}

export default function MarcheDetailPage() {
  const { id } = useParams<{ id: string }>();
  const marcheId = Number(id);
  const { user } = useSession();
  const [m, setM] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [alerts, setAlerts] = useState<BackendAlert[] | null>(null);
  const [deadlines, setDeadlines] = useState<DeadlineItem[] | null>(null);
  const [milestones, setMilestones] = useState<Probe<Milestone[]> | null>(null);
  const [declarations, setDeclarations] = useState<Probe<Declaration[]> | null>(null);
  const [sideError, setSideError] = useState<string | null>(null);
  const [os, setOs] = useState({ numero: "", type: "DEMARRAGE", date: "", jours: "" });
  const canWrite = !!user && WRITERS.includes(user.role);
  const canDeclare = !!user && DECLARERS.includes(user.role);

  const load = useCallback(() => {
    apiRequest<Detail>(`/marches/${marcheId}`).then(setM).catch((e) => setError(errorMessage(e)));
  }, [marcheId]);

  useEffect(() => {
    load();
    const fail = (e: unknown) => setSideError(errorMessage(e));
    // Open + resolved alerts: historical delays stay visible after resolution.
    Promise.all([listAlerts(), listAlerts("RESOLVED")])
      .then(([open, resolved]) => setAlerts([...open, ...resolved].filter((a) => a.marche?.id === marcheId)))
      .catch(fail);
    listDeadlines(365).then((d) => setDeadlines(d.items.filter((i) => i.marcheId === marcheId))).catch(fail);
    probeMilestones(marcheId).then(setMilestones).catch(fail);
    probeProjectDeclarations(marcheId).then(setDeclarations).catch(fail);
  }, [load, marcheId]);

  async function act(path: string, body?: object) {
    setActionError(null);
    try {
      await apiRequest(path, { method: "POST", body: body ? JSON.stringify(body) : undefined });
      load();
    } catch (e) {
      setActionError(errorMessage(e));
    }
  }

  if (error && !m) return <ErrorNote message={error} />;
  if (!m) return <Loading />;

  const declList = declarations?.available ? declarations.data : [];
  const activeAlerts = (alerts ?? []).filter((a) => a.status !== "RESOLVED");
  const majedHref = `/chat?marcheId=${m.id}&ref=${encodeURIComponent(m.reference)}`;

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <Link href="/marches" className="inline-flex items-center gap-1 text-sm text-afi-ocean">
        <ArrowLeft className="h-4 w-4 rtl:rotate-180" /> Projets
      </Link>

      <section className="rounded-lg border bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Tag tone="info">{PROJECT_TYPE_LABELS.ENTREPRENEUR}</Tag>
              {m.isDemo && <Tag tone="warn">données fictives de démonstration</Tag>}
              {m.confidential && <Tag>confidentiel</Tag>}
            </div>
            <h2 className="mt-1 text-lg font-bold text-afi-deep">{m.reference}</h2>
            <p className="text-sm" dir="auto">{m.objet}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {canDeclare && (
              <Link href={`/declarations/nouvelle?marcheId=${m.id}`} className="flex items-center gap-1.5 rounded-md border border-afi-deep px-3 py-1.5 text-sm text-afi-deep hover:bg-afi-mist">
                <FilePenLine className="h-4 w-4" /> Déclarer un travail réalisé
              </Link>
            )}
            <Link href={majedHref} className="flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:bg-afi-ocean">
              <MessageSquare className="h-4 w-4" /> Demander à Majed
            </Link>
          </div>
        </div>
        <dl className="mt-3 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-3">
          <div><dt className="text-xs text-muted-foreground">Entreprise titulaire</dt><dd>{m.titulaire ?? "—"}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Nature · procédure</dt><dd>{m.nature} · {m.procedure}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Statut</dt><dd>{m.status}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Montant du contrat</dt><dd>{dt(m.montantContrat)}{m.montantContrat == null && m.montantEstime != null ? ` (estimé ${dt(m.montantEstime)})` : ""}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Délai contractuel</dt><dd>{m.delaiExecution ?? "—"} {m.delaiUnite?.toLowerCase() ?? ""}{m.delaiSource ? <span className="text-xs text-muted-foreground"> · {m.delaiSource}</span> : null}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Avancement physique déclaré</dt><dd>{m.avancementPhysique ?? "—"} % (prévu {m.avancementPrevu ?? "—"} %)</dd></div>
          <div><dt className="text-xs text-muted-foreground">Direction</dt><dd>{m.direction ?? "—"}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Agent AFI affecté</dt><dd className="text-muted-foreground">non exposé par l&apos;API</dd></div>
        </dl>
      </section>

      {sideError && <ErrorNote message={sideError} />}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Section title="Jalons et échéances applicables">
            <div className="space-y-3">
              {!milestones ? (
                <Loading />
              ) : !milestones.available ? (
                <PendingBackend title="Jalons contractuels du projet" endpoint={milestones.endpoint}>
                  Les jalons doivent provenir du marché / cahier des charges ou de données validées par l&apos;AFI. L&apos;interface ne
                  permet pas de les saisir librement.
                </PendingBackend>
              ) : milestones.data.length === 0 ? (
                <Empty>Aucun jalon enregistré pour ce projet.</Empty>
              ) : (
                <ul className="divide-y text-sm">
                  {milestones.data.map((j) => (
                    <li key={j.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span>
                        {j.label}
                        <span className="block text-xs text-muted-foreground">
                          Échéance : {j.deadline ? day(j.deadline) : "non renseignée"}
                          {j.deadlineSource ? ` · ${j.deadlineSource}` : ""}
                          {j.deadlineChangedAt ? ` · modifiée officiellement le ${day(j.deadlineChangedAt)}` : ""}
                        </span>
                      </span>
                      <Tag tone={MILESTONE_STATUS[j.status]?.tone ?? "neutral"}>{MILESTONE_STATUS[j.status]?.label ?? j.status}</Tag>
                    </li>
                  ))}
                </ul>
              )}

              <div>
                <p className="mb-1 text-xs font-semibold text-muted-foreground">Échéances calculées par le moteur de règles</p>
                {!deadlines ? (
                  <Loading />
                ) : deadlines.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Aucune échéance calculée sur les 12 prochains mois.</p>
                ) : (
                  <ul className="divide-y text-sm">
                    {deadlines.map((d) => (
                      <li key={`${d.type}-${d.dueDate}`} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                        <span>
                          {d.label}
                          <span className="block text-xs text-muted-foreground">{d.basis}</span>
                        </span>
                        <span className={`text-xs ${d.daysLeft < 0 ? "text-destructive" : d.daysLeft <= 5 ? "text-afi-warm-text" : ""}`}>
                          {day(d.dueDate)} · {daysLabel(d.daysLeft)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </Section>

          <Section title="Situation calculée (moteur de règles)">
            <div className="text-sm">
              <p>
                Fin contractuelle : <strong>{day(m.situation.endDate)}</strong> · Retard :{" "}
                <strong>{m.situation.delayDays ?? "non calculable"}{m.situation.delayDays != null ? " j" : ""}</strong>
                {m.situation.delayProvisional ? " (à ce jour)" : ""}
              </p>
              {m.situation.steps.length > 0 && <ol className="mt-2 list-decimal ps-5 text-xs text-muted-foreground" dir="ltr">{m.situation.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>}
              {m.situation.missing.length > 0 && <p className="mt-2 text-xs text-afi-warm-text">Données manquantes : {m.situation.missing.join(" ; ")}</p>}
              {m.penalty && m.penalty.result.amount != null && (
                <p className="mt-2">Pénalités indicatives : <strong>{dt(m.penalty.result.amount)}</strong> <span className="text-xs text-muted-foreground">({m.penalty.source.text}) — à valider par le service habilité</span></p>
              )}
              {m.penaltyMissing.length > 0 && <p className="mt-1 text-xs text-afi-warm-text">Pénalités non calculables : {m.penaltyMissing.join(" ; ")}</p>}
              {m.risk.length > 0 && <ul className="mt-2 list-disc ps-5 text-xs">{m.risk.map((r, i) => <li key={i}>{r.detail}</li>)}</ul>}
            </div>
          </Section>

          <Section title="Ordres de service">
            <ul className="divide-y text-sm">
              {m.ordres.map((o) => (
                <li key={o.id} className="flex items-center justify-between py-1.5">
                  <span>{o.numero} · {o.type} · {day(o.date)}{o.jours ? ` · +${o.jours} j` : ""}</span>
                  {o.validated ? (
                    <span className="flex items-center gap-1 text-xs text-afi-green-text"><CheckCircle2 className="h-3.5 w-3.5" /> pièce validée</span>
                  ) : canWrite ? (
                    <button onClick={() => act(`/marches/ordres-service/${o.id}/validate`)} className="rounded border px-2 py-0.5 text-xs">Valider la pièce</button>
                  ) : (
                    <span className="text-xs text-afi-warm-text">non validé</span>
                  )}
                </li>
              ))}
              {m.ordres.length === 0 && <li className="py-1.5 text-xs text-muted-foreground">Aucun ordre de service saisi.</li>}
            </ul>
            {canWrite && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  act(`/marches/${m.id}/ordres-service`, os);
                }}
                className="mt-3 flex flex-wrap gap-2"
              >
                <input required placeholder="N°" value={os.numero} onChange={(e) => setOs({ ...os, numero: e.target.value })} className={field} />
                <select value={os.type} onChange={(e) => setOs({ ...os, type: e.target.value })} className={field}>
                  {["DEMARRAGE", "ARRET", "REPRISE", "PROLONGATION", "AUTRE"].map((t) => <option key={t}>{t}</option>)}
                </select>
                <input required type="date" value={os.date} onChange={(e) => setOs({ ...os, date: e.target.value })} className={field} />
                {os.type === "PROLONGATION" && <input placeholder="jours" value={os.jours} onChange={(e) => setOs({ ...os, jours: e.target.value })} className={field} />}
                <button className="rounded-md bg-primary px-2.5 py-1 text-xs text-primary-foreground">Ajouter l&apos;OS</button>
              </form>
            )}
            {actionError && <div className="mt-2"><ErrorNote message={actionError} /></div>}
          </Section>

          <div className="grid gap-4 md:grid-cols-2">
            <Section title="Décomptes (statuts déclarés)">
              <ul className="divide-y text-xs">
                {m.decomptes.map((d) => <li key={d.id} className="py-1">{d.numero} · {dt(d.montant)} · {d.status} · constaté {day(d.dateConstatation)} · payé {day(d.datePaiement)}</li>)}
                {m.decomptes.length === 0 && <li className="text-muted-foreground">Aucun décompte saisi.</li>}
              </ul>
            </Section>
            <Section title="Garanties, avenants, réceptions">
              <ul className="space-y-1 text-xs">
                {m.garanties.map((g) => <li key={`g${g.id}`}>Garantie {g.type} · {dt(g.montant)} · échéance {day(g.dateEcheance)} · {g.status}</li>)}
                {m.avenants.map((a) => <li key={`a${a.id}`}>Avenant {a.numero} · {a.status} · {a.joursDelta ?? 0} j · {dt(a.montantDelta)}</li>)}
                {m.receptions.map((r) => <li key={`r${r.id}`}>Réception {r.type} le {day(r.date)}</li>)}
                {m.garanties.length + m.avenants.length + m.receptions.length === 0 && <li className="text-muted-foreground">Aucune donnée saisie.</li>}
              </ul>
            </Section>
          </div>

          <Section title="Documents contractuels">
            <p className="text-xs text-muted-foreground">
              Le lien entre un projet et ses documents (marché, CCAP, CPS, avenants) n&apos;est pas exposé par l&apos;API : les documents
              contractuels sont consultables dans la{" "}
              <Link href="/documents?type=CONTRACTUEL" className="text-afi-ocean underline">base documentaire</Link>, selon vos droits.
            </p>
          </Section>
        </div>

        <div className="space-y-4">
          <Section title={`Alertes du projet (${activeAlerts.length} active${activeAlerts.length > 1 ? "s" : ""})`}>
            {!alerts ? (
              <Loading />
            ) : alerts.length === 0 ? (
              <Empty>Aucune alerte, active ou résolue.</Empty>
            ) : (
              <ul className="space-y-2">
                {alerts.map((a) => <AlertItem key={a.id} alert={a} compact />)}
              </ul>
            )}
          </Section>

          <Section
            title="Déclarations de travaux réalisés"
            action={canDeclare ? <Link href={`/declarations/nouvelle?marcheId=${m.id}`} className="text-xs text-afi-ocean hover:underline">Nouvelle</Link> : undefined}
          >
            {!declarations ? (
              <Loading />
            ) : !declarations.available ? (
              <PendingBackend title="Déclarations du projet" endpoint={declarations.endpoint} />
            ) : declList.length === 0 ? (
              <Empty>Aucune déclaration pour ce projet.</Empty>
            ) : (
              <ul className="divide-y text-sm">
                {declList.map((d) => (
                  <li key={d.id} className="py-2">
                    <p>{d.milestoneLabel ?? d.description}</p>
                    <p className="text-xs text-muted-foreground">{d.declaredBy.name} · constaté le {day(d.observedAt)}</p>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Historique du projet">
            <Timeline events={buildTimeline(m, alerts ?? [], declList)} />
            <p className="mt-3 text-[11px] text-muted-foreground">Construit à partir des enregistrements du backend (OS, avenants, décomptes, réceptions, alertes, déclarations).</p>
          </Section>
        </div>
      </div>
    </div>
  );
}
