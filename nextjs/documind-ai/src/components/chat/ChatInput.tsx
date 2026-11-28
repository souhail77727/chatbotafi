"use client";

import { useState } from "react";
import { SendHorizontal } from "lucide-react";

const MAX_LENGTH = 4000;

export default function ChatInput({
  onSend,
  disabled,
  placeholder = "Posez votre question (français, العربية, tounsi)…",
  disclaimer,
}: {
  onSend: (message: string) => void;
  disabled?: boolean;
  placeholder?: string;
  disclaimer?: string;
}) {
  const [value, setValue] = useState("");

  function submit() {
    const message = value.trim();
    if (!message || disabled) return;
    onSend(message);
    setValue("");
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-3">
      <div className="flex items-end gap-2 rounded-xl border bg-white p-2 focus-within:ring-2 focus-within:ring-ring">
        <textarea
          value={value}
          onChange={(e) => setValue(e.target.value.slice(0, MAX_LENGTH))}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          rows={1}
          dir="auto"
          placeholder={placeholder}
          aria-label="Votre question"
          className="max-h-40 min-h-[40px] flex-1 resize-none bg-transparent px-2 py-2 text-sm outline-none"
        />
        <button
          onClick={submit}
          disabled={disabled || !value.trim()}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground transition hover:bg-afi-ocean disabled:opacity-40"
          aria-label="Envoyer"
        >
          <SendHorizontal className="h-4 w-4" />
        </button>
      </div>
      <p className="mt-2 text-center text-[11px] text-muted-foreground">
        {disclaimer ??
          "Majed est un outil d'assistance : les décisions restent du ressort des personnes habilitées."}
      </p>
    </div>
  );
}
