"use client";

import { useState } from "react";
import { ChevronDown, ExternalLink, FileText } from "lucide-react";
import type { Source } from "@/lib/types";
import SourceTypeBadge from "@/components/documents/SourceTypeBadge";

export default function SourceCard({ source }: { source: Source }) {
  const [open, setOpen] = useState(false);
  const official = source.validated && source.sourceType !== "DEMONSTRATION";

  return (
    <div className="rounded-lg border bg-white text-sm">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-start gap-2 px-3 py-2 text-start"
        aria-expanded={open}
      >
        <span className="mt-0.5 rounded bg-afi-deep px-1.5 text-xs font-bold text-white">{source.key}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium text-foreground" dir="auto">
              {source.title}
            </span>
            {source.article && <span className="font-semibold text-afi-deep">{source.article}</span>}
          </div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            <SourceTypeBadge type={source.sourceType} />
            <span className="rounded border px-1.5 text-[11px] text-muted-foreground">{source.legalStatusLabel}</span>
            <span
              className={`rounded px-1.5 text-[11px] ${
                official ? "bg-afi-sage text-afi-green-text" : "bg-amber-50 text-afi-warm-text"
              }`}
            >
              {official ? "Validé AFI" : "Non validé"}
            </span>
            {source.reference && <span className="text-[11px] text-muted-foreground">{source.reference}</span>}
            {source.version && <span className="text-[11px] text-muted-foreground">version {source.version}</span>}
          </div>
        </div>
        <ChevronDown className={`mt-1 h-4 w-4 shrink-0 text-muted-foreground transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="border-t px-3 py-2">
          <p dir="auto" className="whitespace-pre-wrap text-xs leading-5 text-muted-foreground">
            {source.content}
          </p>
          <div className="mt-2 flex items-center gap-3 text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1">
              <FileText className="h-3 w-3" /> {source.document}
            </span>
            <span>Pertinence : {Math.round(source.score * 100)} %</span>
            {source.sourceUrl && (
              <a
                href={source.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-afi-ocean underline"
              >
                Source officielle <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
