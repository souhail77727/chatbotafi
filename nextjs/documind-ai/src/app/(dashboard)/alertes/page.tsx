"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { apiRequest, errorMessage } from "@/lib/api";
import { useSession } from "@/components/providers/SessionProvider";

interface Alert {
  id: number;
  type: string;
  severity: "INFO" | "ATTENTION" | "CRITIQUE";
  title: string;
  message: string;
  status: string;
  dueDate: string | null;
  createdAt: string;
  marche: { id: number; reference: string; isDemo: boolean } | null;
}

const STYLE = {
  CRITIQUE: "border-destructive/40 bg-red-50",
  ATTENTION: "border-amber-300 bg-amber-50",
  INFO: "border-afi-ice bg-afi-mist/40",
};
const ORDER = { CRITIQUE: 0, ATTENTION: 1, INFO: 2 };

export default function AlertesPage() {
  const { user } = useSession();
  const [alerts, setAlerts] = useState<Alert[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const canRefresh = user?.role === "ADMIN" || user?.role === "DIRECTION";

  const load = useCallback(() => {
    apiRequest<Alert[]>("/alerts")
      .then((a) => setAlerts([...a].sort((x, y) => ORDER[x.severity] - ORDER[y.severity])))
      .catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function refresh() {
    try {
      const r = await apiRequest<{ active: number; resolved: number }>("/alerts/refresh", { method: "POST" });
      setInfo(`${r.active} alerte(s) active(s), ${r.resolved} résolue(s).`);
      load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function ack(id: number) {
    await apiRequest(`/alerts/${id}/ack`, { method: "POST" }).catch((e) => setError(errorMessage(e)));
    load();
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Alertes calculées à partir des données saisies (retards, garanties, mandatements, échéances, veille). Les seuils de rappel sont des paramètres de pilotage, pas des délais légaux.
        </p>
        {canRefresh && (
          <button onClick={refresh} className="flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground">
            <RefreshCw className="h-4 w-4" /> Recalculer
          </button>
        )}
      </div>
      {info && <p className="rounded-md bg-afi-sage px-3 py-2 text-sm text-afi-green-text">{info}</p>}
      {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-destructive">{error}</p>}
      {!alerts ? (
        <p className="text-sm text-muted-foreground">Chargement…</p>
      ) : alerts.length === 0 ? (
        <p className="rounded-lg border bg-white p-4 text-sm text-muted-foreground">Aucune alerte ouverte.</p>
      ) : (
        <ul className="space-y-2">
          {alerts.map((a) => (
            <li key={a.id} className={`rounded-lg border p-3 text-sm ${STYLE[a.severity]}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">{a.title}</p>
                <span className="text-xs">{a.severity} · {a.status}</span>
              </div>
              <p className="mt-1">{a.message}</p>
              <div className="mt-2 flex items-center gap-3 text-xs">
                {a.marche && <Link href={`/marches/${a.marche.id}`} className="text-afi-ocean underline">{a.marche.reference}</Link>}
                {a.status === "OPEN" && <button onClick={() => ack(a.id)} className="rounded border bg-white px-2 py-0.5">Marquer comme vue</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
