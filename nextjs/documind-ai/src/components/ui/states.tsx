import type { ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, Construction, Loader2 } from "lucide-react";

/** Shared loading / empty / error / "awaiting backend" states. */

export function Loading({ label = "Chargement…" }: { label?: string }) {
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
      <Loader2 className="h-4 w-4 animate-spin" /> {label}
    </p>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-dashed bg-white px-4 py-6 text-center text-sm text-muted-foreground">{children}</p>;
}

export function ErrorNote({ message }: { message: string }) {
  return (
    <p role="alert" className="flex items-start gap-2 rounded-md bg-red-50 px-3 py-2 text-sm text-destructive">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {message}
    </p>
  );
}

/**
 * Marks a feature whose backend endpoint does not exist yet. Shows the
 * expected contract so nobody mistakes it for a working feature.
 */
export function PendingBackend({ title, endpoint, children }: { title: string; endpoint: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-afi-stone bg-muted/60 px-4 py-3 text-sm">
      <p className="flex items-center gap-2 font-semibold text-foreground">
        <Construction className="h-4 w-4 text-afi-warm-text" /> {title} — en attente d&apos;intégration backend
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        Endpoint attendu : <code className="rounded bg-white px-1">{endpoint}</code> (non exposé par l&apos;API actuelle).
        Aucune donnée n&apos;est simulée. Contrat détaillé : <code>docs/MAJED_FRONTEND_MVP.md</code>.
      </p>
      {children && <div className="mt-2 text-xs text-muted-foreground">{children}</div>}
    </div>
  );
}

export function Section({
  title,
  action,
  children,
  className = "",
}: {
  title: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-lg border bg-white p-4 ${className}`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-afi-deep">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function SectionLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="text-xs text-afi-ocean underline-offset-2 hover:underline">
      {children}
    </Link>
  );
}

const TONES = {
  neutral: "border-border bg-white text-muted-foreground",
  info: "border-afi-ice bg-afi-mist/50 text-afi-deep",
  warn: "border-amber-300 bg-amber-50 text-afi-warm-text",
  danger: "border-destructive/40 bg-red-50 text-destructive",
  ok: "border-afi-sage bg-afi-sage text-afi-green-text",
};

export function Tag({ tone = "neutral", children, title }: { tone?: keyof typeof TONES; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium ${TONES[tone]}`}>
      {children}
    </span>
  );
}

export function Stat({ label, value, hint, href }: { label: string; value: ReactNode; hint?: string; href?: string }) {
  const body = (
    <>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-bold text-foreground">{value}</p>
      {hint && <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>}
    </>
  );
  return href ? (
    <Link href={href} className="block rounded-lg border bg-white p-3 transition hover:border-afi-deep">
      {body}
    </Link>
  ) : (
    <div className="rounded-lg border bg-white p-3">{body}</div>
  );
}
