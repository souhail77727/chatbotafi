/* eslint-disable @next/next/no-img-element */

/**
 * Official AFI logo (extracted unmodified from "LOGO AFI.pdf", whitespace
 * trimmed). Never recolour, stretch or redraw it. The wrapper keeps the clear
 * space (≈ height of the "A" of AFI) around it.
 */
export default function AfiLogo({ height = 56, className = "" }: { height?: number; className?: string }) {
  return (
    <span
      className={`inline-flex bg-white ${className}`}
      style={{ padding: Math.round(height * 0.16) }}
    >
      <img
        src={height > 80 ? "/brand/afi-logo.png" : "/brand/afi-logo-sm.png"}
        alt="AFI — Agence Foncière Industrielle"
        style={{ height, width: "auto" }}
      />
    </span>
  );
}
