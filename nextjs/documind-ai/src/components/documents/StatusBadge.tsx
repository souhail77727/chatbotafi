const STATUS: Record<string, { label: string; className: string }> = {
  Ready: { label: "Indexé", className: "bg-afi-sage text-afi-green-text" },
  Processing: { label: "Indexation…", className: "bg-afi-mist text-afi-deep" },
  Failed: { label: "Échec", className: "bg-red-50 text-destructive" },
};

export default function StatusBadge({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status, className: "bg-muted text-muted-foreground" };
  return <span className={`rounded px-2 py-0.5 text-xs font-medium ${s.className}`}>{s.label}</span>;
}
