import { Tag } from "@/components/ui/states";
import { dateTime, day } from "@/lib/operations";

export interface TimelineEvent {
  date: string;
  kind: string;
  label: string;
  detail?: string | null;
  by?: string | null;
  tone?: "neutral" | "info" | "warn" | "danger" | "ok";
  /** true when the date has a time of day worth showing (records), false for document dates */
  withTime?: boolean;
}

/**
 * Chronological activity of a project, built only from records returned by
 * the backend (no inferred or computed events). Most recent first.
 */
export default function Timeline({ events }: { events: TimelineEvent[] }) {
  const sorted = [...events].filter((e) => e.date).sort((a, b) => b.date.localeCompare(a.date));
  if (sorted.length === 0) return <p className="text-sm text-muted-foreground">Aucun événement enregistré.</p>;
  return (
    <ol className="relative space-y-3 border-s border-border ps-5">
      {sorted.map((e, i) => (
        <li key={`${e.kind}-${e.date}-${i}`} className="relative">
          <span
            className={`absolute -start-[25px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white ${
              e.tone === "danger" ? "bg-destructive" : e.tone === "warn" ? "bg-amber-400" : e.tone === "ok" ? "bg-afi-green" : "bg-afi-deep"
            }`}
            aria-hidden
          />
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <time dateTime={e.date}>{e.withTime ? dateTime(e.date) : day(e.date)}</time>
            <Tag tone={e.tone ?? "neutral"}>{e.kind}</Tag>
            {e.by && <span>par {e.by}</span>}
          </div>
          <p className="text-sm text-foreground" dir="auto">{e.label}</p>
          {e.detail && <p className="text-xs text-muted-foreground" dir="auto">{e.detail}</p>}
        </li>
      ))}
    </ol>
  );
}
