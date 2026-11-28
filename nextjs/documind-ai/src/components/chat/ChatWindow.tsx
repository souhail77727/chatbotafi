"use client";

import { useEffect, useRef } from "react";
import ChatMessage from "./ChatMessage";
import type { Message } from "@/lib/types";

export default function ChatWindow({
  messages,
  isLoading,
  thinking = "Majed analyse votre demande…",
}: {
  messages: Message[];
  isLoading: boolean;
  thinking?: string;
}) {
  const bottomRef = useRef<HTMLDivElement>(null);
  const lastRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Show the start of a new answer (answers with sources can be long);
    // otherwise follow the conversation to the bottom.
    const last = messages[messages.length - 1];
    if (!isLoading && last?.role === "assistant") {
      lastRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, isLoading]);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 px-4 py-6" aria-live="polite">
      {messages.map((message, index) => (
        <div key={`${message.conversationId ?? "m"}-${index}`} ref={index === messages.length - 1 ? lastRef : undefined}>
          <ChatMessage
            message={message}
            question={message.role === "assistant" ? messages[index - 1]?.content : undefined}
          />
        </div>
      ))}

      {isLoading && (
        <div className="flex gap-3">
          <div className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full border bg-white sm:flex">
            <span className="text-[11px] font-bold text-afi-deep">M</span>
          </div>
          <div className="rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-2">
              <span className="flex gap-1">
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-afi-deep [animation-delay:-0.3s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-afi-sky [animation-delay:-0.15s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-afi-green" />
              </span>
              {thinking}
            </span>
          </div>
        </div>
      )}
      <div ref={bottomRef} />
    </div>
  );
}
