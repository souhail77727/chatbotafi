"use client";

import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { AlertTriangle, Flag, Info, User } from "lucide-react";
import SourceCard from "./SourceCard";
import MajedPanel from "./MajedPanel";
import type { Message } from "@/lib/types";
import { apiRequest, errorMessage } from "@/lib/api";

export default function ChatMessage({ message, question }: { message: Message; question?: string }) {
  const isUser = message.role === "user";
  const [flagged, setFlagged] = useState(!!message.flagged);
  const [flagOpen, setFlagOpen] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [flagError, setFlagError] = useState<string | null>(null);

  const sources = message.sources ?? [];
  // Sources the answer actually cites ([S1], S2…) come first; the other
  // retrieved passages stay available but folded.
  const isCited = (key: string) => new RegExp(`\\b${key}\\b`).test(message.content);
  const cited = sources.filter((s) => isCited(s.key));
  const others = sources.filter((s) => !isCited(s.key));
  const shown = cited.length > 0 ? cited : sources;
  const folded = cited.length > 0 ? others : [];
  const unofficial = shown.some((s) => s.sourceType === "DEMONSTRATION" || !s.validated);

  async function submitFlag() {
    if (!message.conversationId) return;
    try {
      await apiRequest(`/chat/conversations/${message.conversationId}/flag`, {
        method: "POST",
        body: JSON.stringify({ feedback }),
      });
      setFlagged(true);
      setFlagOpen(false);
    } catch (error) {
      setFlagError(errorMessage(error));
    }
  }

  if (isUser) {
    return (
      <div className="flex justify-end gap-3">
        <div
          dir="auto"
          className="max-w-[85%] whitespace-pre-wrap rounded-xl rounded-ee-sm bg-primary px-4 py-2.5 text-sm leading-6 text-primary-foreground"
        >
          {message.content}
        </div>
        <div className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full bg-afi-mist sm:flex">
          <User className="h-4 w-4 text-afi-deep" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex gap-3">
      <div className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full border bg-white sm:flex">
        <span className="text-[11px] font-bold text-afi-deep" title="Majed">M</span>
      </div>
      <div
        className={`min-w-0 max-w-[92%] rounded-xl rounded-es-sm border bg-card px-4 py-3 ${
          message.error ? "border-destructive/40" : ""
        }`}
      >
        {message.error ? (
          <p className="flex items-start gap-2 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            {message.content}
          </p>
        ) : (
          <div dir="auto" className="afi-markdown text-card-foreground">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>
          </div>
        )}

        {message.majed && !message.error && <MajedPanel majed={message.majed} question={question} />}

        {message.noSource && (
          <p className="mt-3 flex items-center gap-2 rounded-md bg-afi-mist px-3 py-2 text-xs text-afi-deep">
            <Info className="h-3.5 w-3.5" /> Aucun passage pertinent trouvé dans la base documentaire.
          </p>
        )}

        {sources.length > 0 && (
          <div className="mt-4 border-t pt-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {cited.length > 0 ? `Sources citées (${cited.length})` : `Passages consultés (${sources.length})`}
            </p>
            {unofficial && (
              <p className="mb-2 flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-afi-warm-text">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Certaines sources ne sont pas validées par l&apos;AFI ou sont des documents de démonstration : ne pas
                les considérer comme une position officielle.
              </p>
            )}
            <div className="space-y-2">
              {shown.map((source) => (
                <SourceCard key={`${source.key}-${source.chunkId}`} source={source} />
              ))}
            </div>
            {folded.length > 0 && (
              <details className="mt-2">
                <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
                  Autres passages consultés mais non cités ({folded.length})
                </summary>
                <div className="mt-2 space-y-2">
                  {folded.map((source) => (
                    <SourceCard key={`${source.key}-${source.chunkId}`} source={source} />
                  ))}
                </div>
              </details>
            )}
          </div>
        )}

        {message.conversationId && !message.error && (
          <div className="mt-3 text-xs">
            {flagged ? (
              <span className="text-muted-foreground">Merci : la réponse a été signalée pour vérification.</span>
            ) : flagOpen ? (
              <div className="space-y-2">
                <textarea
                  value={feedback}
                  onChange={(e) => setFeedback(e.target.value)}
                  placeholder="Qu'est-ce qui est inexact ou manquant ? (facultatif)"
                  className="w-full rounded-md border p-2 text-xs outline-none focus:ring-2 focus:ring-ring"
                  rows={2}
                  dir="auto"
                />
                {flagError && <p className="text-destructive">{flagError}</p>}
                <div className="flex gap-2">
                  <button onClick={submitFlag} className="rounded-md bg-primary px-3 py-1 text-primary-foreground">
                    Envoyer le signalement
                  </button>
                  <button onClick={() => setFlagOpen(false)} className="rounded-md px-3 py-1 text-muted-foreground">
                    Annuler
                  </button>
                </div>
              </div>
            ) : (
              <button
                onClick={() => setFlagOpen(true)}
                className="flex items-center gap-1 text-muted-foreground hover:text-afi-warm-text"
              >
                <Flag className="h-3 w-3" /> Signaler une réponse erronée
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
