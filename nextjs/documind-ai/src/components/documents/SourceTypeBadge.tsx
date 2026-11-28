import { SOURCE_TYPE_LABELS } from "@/lib/types";

// Each source rank gets a distinct, readable style (BF03: never present a
// lower-ranked source as a regulation).
const STYLES: Record<string, string> = {
  REGLEMENTAIRE: "bg-afi-deep text-white",
  DOCTRINE_ONMP: "bg-afi-blue-grey text-afi-deep",
  INTERNE_AFI: "bg-afi-sage text-afi-green-text",
  CONTRACTUEL: "bg-afi-sand text-[#5b3a24]",
  DEMONSTRATION: "border border-dashed border-afi-warm-text text-afi-warm-text",
};

export default function SourceTypeBadge({ type }: { type: string }) {
  return (
    <span className={`whitespace-nowrap rounded px-1.5 text-[11px] font-medium ${STYLES[type] ?? "border text-muted-foreground"}`}>
      {SOURCE_TYPE_LABELS[type] ?? type}
    </span>
  );
}
