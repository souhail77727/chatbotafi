"use client";

import { useState } from "react";
import { BookOpenCheck, Scale, ShieldCheck } from "lucide-react";
import ChatWindow from "@/components/chat/ChatWindow";
import ChatInput from "@/components/chat/ChatInput";
import { apiRequest, errorMessage } from "@/lib/api";
import { useChat } from "@/components/layout/MainLayout";
import type { Source } from "@/lib/types";

// Example questions drawn from the use cases of the AFI cahier des charges.
const SUGGESTIONS = [
  "Quels sont les seuils de la procédure simplifiée pour des marchés de travaux ?",
  "Quel est le rôle de la commission d’achats spécifique aux marchés à procédure simplifiée ?",
  "Dans quel délai le règlement définitif doit-il être soumis à la commission de contrôle des marchés ?",
  "ما هي حالات اللجوء إلى الإجراءات المبسطة في الصفقات العمومية؟",
];

interface ChatResponse {
  answer: string;
  sources: Source[];
  chatId: number;
  conversationId: number;
  noSource: boolean;
}

export default function ChatPage() {
  const { activeChatId, setActiveChatId, messages, setMessages, refreshChats } = useChat();
  const [isLoading, setIsLoading] = useState(false);

  async function sendMessage(message: string) {
    if (!message.trim() || isLoading) return;
    setMessages((prev) => [...prev, { role: "user", content: message }]);
    setIsLoading(true);

    try {
      const data = await apiRequest<ChatResponse>("/chat", {
        method: "POST",
        body: JSON.stringify({ message, chatId: activeChatId }),
      });
      const isNewChat = !activeChatId;
      setActiveChatId(data.chatId);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: data.answer,
          sources: data.sources ?? [],
          conversationId: data.conversationId,
          noSource: data.noSource,
        },
      ]);
      if (isNewChat) refreshChats();
    } catch (error) {
      setMessages((prev) => [...prev, { role: "assistant", content: errorMessage(error), error: true }]);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="-m-4 flex h-[calc(100vh-59px)] flex-col lg:-m-6">
      <div className="flex-1 overflow-y-auto">
        {messages.length === 0 ? (
          <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-center px-4 py-8">
            <h2 className="text-2xl font-bold text-afi-deep">Bienvenue sur l&apos;assistant marchés publics de l&apos;AFI</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Posez vos questions sur la passation, l&apos;exécution et le règlement des marchés publics. Les réponses
              s&apos;appuient uniquement sur la base documentaire de l&apos;AFI et citent leurs sources.
            </p>

            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              {[
                { icon: BookOpenCheck, title: "Réponses sourcées", text: "Texte, article et version cités." },
                { icon: Scale, title: "Hiérarchie des sources", text: "Décret, doctrine ONMP, règles internes." },
                { icon: ShieldCheck, title: "Aide à la décision", text: "Aucune décision ni signature automatique." },
              ].map(({ icon: Icon, title, text }) => (
                <div key={title} className="rounded-lg border bg-white p-3">
                  <Icon className="h-5 w-5 text-afi-deep" />
                  <p className="mt-2 text-sm font-semibold">{title}</p>
                  <p className="text-xs text-muted-foreground">{text}</p>
                </div>
              ))}
            </div>

            <p className="mt-6 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Exemples de questions
            </p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => sendMessage(s)}
                  dir="auto"
                  className="rounded-lg border bg-white px-3 py-2.5 text-start text-sm transition hover:border-afi-deep hover:bg-afi-mist/40"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <ChatWindow messages={messages} isLoading={isLoading} />
        )}
      </div>
      <div className="border-t bg-afi-mist/30">
        <ChatInput onSend={sendMessage} disabled={isLoading} />
      </div>
    </div>
  );
}
