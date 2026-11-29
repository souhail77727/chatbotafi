"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { apiRequest, errorMessage } from "@/lib/api";
import { useSession } from "@/components/providers/SessionProvider";
import AlertItem from "@/components/operations/AlertItem";
import { Empty, ErrorNote, Loading, PendingBackend, Section } from "@/components/ui/states";
import {
  listAlerts,
  probeEscalatedAlerts,
  SEVERITY_LABELS,
  type AlertSeverity,
  type AlertStatus,
  type BackendAlert,
  type Probe,
} from "@/lib/operations";

const field = "rounded-md border bg-white px-2.5 py-1.5 text-sm outline-none focus:ring-2 focus:ring-ring";
const ORDER: AlertSeverity[] = ["CRITIQUE", "ATTENTION", "INFO"];
type StatusFilter = "ACTIVE" | AlertStatus;

export default function AlertesPage() {
  const { user } = useSession();
  const [alerts, setAlerts] = useState<BackendAlert[] | null>(null);
  const [escalated, setEscalated] = useState<Probe<BackendAlert[]> | null>(null);
  const [status, setStatus] = useState<StatusFilter>("ACTIVE");
  const [severity, setSeverity] = useState<"" | AlertSeverity>("");
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const canRefresh = user?.role === "ADMIN" || user?.role === "DIRECTION";

  const load = useCallback(() => {
    // "Actives" = the backend default (everything not resolved).
    listAlerts(status === "ACTIVE" ? undefined : status)
      .then((a) => {
        setAlerts(a);
        setError(null);
      })
      .catch((e) => setError(errorMessage(e)));
  }, [status]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    probeEscalatedAlerts().then(setEscalated).catch(() => setEscalated(null));
  }, []);

  async function refresh() {
    setBusy(true);
    try {
      const r = await apiRequest<{ active: number; resolved: number }>("/alerts/refresh", { method: "POST" });
      setInfo(`Recalcul effectué par le backend : ${r.active} alerte(s) active(s), ${r.resolved} résolue(s).`);
      load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function ack(id: number) {
    try {
      await apiRequest(`/alerts/${id}/ack`, { method: "POST" });
      load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = (alerts ?? []).filter(
      (a) =>
        (!severity || a.severity === severity) &&
        (!needle || a.title.toLowerCase().includes(needle) || a.marche?.reference.toLowerCase().includes(needle)),
    );
    return ORDER.map((s) => ({ severity: s, items: list.filter((a) => a.severity === s) })).filter((g) => g.items.length > 0);
  }, [alerts, severity, q]);

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <p className="max-w-3xl text-sm text-muted-foreground">
        Alertes calculées et persistées par le backend à partir des données saisies (retards, garanties, mandatements, échéances).
        L&apos;interface affiche les valeurs du backend sans recalculer aucun délai. Une alerte résolue reste consultable dans
        l&apos;historique.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <select value={status} onChange={(e) => {
            setAlerts(null);
            setStatus(e.target.value as StatusFilter);
          }} className={field} aria-label="Statut">
          <option value="ACTIVE">Actives (ouvertes et vues)</option>
          <option value="OPEN">Ouvertes</option>
          <option value="ACK">Vues</option>
          <option value="RESOLVED">Résolues (historique)</option>
        </select>
        <select value={severity} onChange={(e) => setSeverity(e.target.value as "" | AlertSeverity)} className={field} aria-label="Gravité">
          <option value="">Toutes gravités</option>
          {ORDER.map((s) => <option key={s} value={s}>{SEVERITY_LABELS[s]}</option>)}
        </select>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Projet ou intitulé…" className={`${field} w-56`} aria-label="Rechercher" />
        {canRefresh && (
          <button onClick={refresh} disabled={busy} className="ms-auto flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-60">
            <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} /> Recalculer (backend)
          </button>
        )}
      </div>

      {info && <p className="rounded-md bg-afi-sage px-3 py-2 text-sm text-afi-green-text">{info}</p>}
      {error && <ErrorNote message={error} />}

      {escalated && !escalated.available && (
        <PendingBackend title="Règle T-5 / T / T+5 sur les déclarations et escalade commune" endpoint={escalated.endpoint}>
          Les alertes actuelles ne portent pas de niveau T-5 / T / T+5 lié aux déclarations de travaux, et restent filtrées par
          périmètre. Dès que le backend renvoie <code>level</code> et <code>escalated</code>, ces informations s&apos;affichent ici et sur
          le tableau de bord commun.
        </PendingBackend>
      )}
      {escalated?.available && (
        <Section title={`Retards escaladés T+5 — visibles par tous les agents (${escalated.data.length})`}>
          {escalated.data.length === 0 ? (
            <Empty>Aucun retard escaladé.</Empty>
          ) : (
            <ul className="space-y-2">{escalated.data.map((a) => <AlertItem key={a.id} alert={a} />)}</ul>
          )}
        </Section>
      )}

      {!alerts ? (
        <Loading />
      ) : groups.length === 0 ? (
        <Empty>Aucune alerte pour ces critères.</Empty>
      ) : (
        groups.map((g) => (
          <Section key={g.severity} title={`${SEVERITY_LABELS[g.severity]} (${g.items.length})`}>
            <ul className="space-y-2">
              {g.items.map((a) => (
                <AlertItem key={a.id} alert={a} onAck={ack} />
              ))}
            </ul>
          </Section>
        ))
      )}
    </div>
  );
}
