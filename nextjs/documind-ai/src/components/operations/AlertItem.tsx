import Link from "next/link";
import { Tag } from "@/components/ui/states";
import {
  ALERT_LEVEL_LABELS,
  ALERT_STATUS_LABELS,
  backendDaysLeft,
  dateTime,
  day,
  daysLabel,
  PROJECT_TYPE_LABELS,
  SEVERITY_LABELS,
  type BackendAlert,
} from "@/lib/operations";

const SEVERITY_TONE = { CRITIQUE: "danger", ATTENTION: "warn", INFO: "info" } as const;
const BAR = { CRITIQUE: "bg-destructive", ATTENTION: "bg-amber-400", INFO: "bg-afi-ice" };

/** One alert, exactly as returned by GET /alerts (no client-side calculation). */
export default function AlertItem({
  alert,
  onAck,
  compact = false,
}: {
  alert: BackendAlert;
  onAck?: (id: number) => void;
  compact?: boolean;
}) {
  const days = backendDaysLeft(alert);
  return (
    <li className="relative overflow-hidden rounded-lg border bg-white ps-4 pe-3 py-2.5 text-sm">
      <span className={`absolute inset-y-0 start-0 w-1 ${BAR[alert.severity]}`} aria-hidden />
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="font-medium text-foreground" dir="auto">{alert.title}</p>
        <div className="flex flex-wrap items-center gap-1">
          <Tag tone={SEVERITY_TONE[alert.severity]}>{SEVERITY_LABELS[alert.severity]}</Tag>
          {alert.level ? (
            <Tag tone={alert.level === "T_PLUS_5" ? "danger" : "neutral"}>{ALERT_LEVEL_LABELS[alert.level]}</Tag>
          ) : null}
          {alert.escalated && <Tag tone="danger">Visible par tous les agents</Tag>}
          <Tag>{ALERT_STATUS_LABELS[alert.status] ?? alert.status}</Tag>
        </div>
      </div>
      {!compact && <p className="mt-1 text-[13px] text-foreground/90" dir="auto">{alert.message}</p>}
      <dl className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
        {alert.marche && (
          <div className="flex gap-1">
            <dt className="sr-only">Projet</dt>
            <dd>
              <Link href={`/marches/${alert.marche.id}`} className="font-medium text-afi-ocean hover:underline">
                {alert.marche.reference}
              </Link>{" "}
              · {PROJECT_TYPE_LABELS.ENTREPRENEUR}
              {alert.marche.isDemo && " · démo"}
            </dd>
          </div>
        )}
        <div className="flex gap-1">
          <dt>Échéance :</dt>
          <dd>{alert.dueDate ? day(alert.dueDate) : "non renseignée"}</dd>
        </div>
        {days != null && (
          <div className="flex gap-1">
            <dt>Délai :</dt>
            <dd className={days < 0 ? "font-medium text-destructive" : ""}>{daysLabel(days)}</dd>
          </div>
        )}
        <div className="flex gap-1">
          <dt>Type :</dt>
          <dd>{alert.type.replace(/_/g, " ").toLowerCase()}</dd>
        </div>
        <div className="flex gap-1">
          <dt>Créée :</dt>
          <dd>{dateTime(alert.createdAt)}</dd>
        </div>
      </dl>
      {onAck && alert.status === "OPEN" && (
        <button onClick={() => onAck(alert.id)} className="mt-2 rounded border bg-white px-2 py-0.5 text-xs hover:bg-muted">
          Marquer comme vue
        </button>
      )}
    </li>
  );
}
