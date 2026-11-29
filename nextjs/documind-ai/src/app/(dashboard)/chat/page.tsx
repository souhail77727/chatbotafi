"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { BookOpenCheck, Briefcase, Calculator, Landmark, ShieldCheck, Workflow, X } from "lucide-react";
import ChatWindow from "@/components/chat/ChatWindow";
import ChatInput from "@/components/chat/ChatInput";
import { apiRequest, errorMessage } from "@/lib/api";
import { useChat } from "@/components/layout/MainLayout";
import { useI18n } from "@/components/providers/LanguageProvider";
import type { MajedInfo, Source } from "@/lib/types";

type AssistantId = "GENERAL" | "PASSATION" | "EXECUTION" | "DIRECTION";

// Example questions drawn from the use cases of the AFI cahier des charges.
const ASSISTANTS: { id: AssistantId; label: string; labelAr: string; icon: typeof Workflow; examples: string[] }[] = [
  {
    id: "GENERAL",
    label: "Majed (automatique)",
    labelAr: "ماجد (تلقائي)",
    icon: Workflow,
    examples: [
      "Quel est le rôle de la commission d’achats spécifique aux marchés à procédure simplifiée ?",
      "ما هي حالات اللجوء إلى الإجراءات المبسطة في الصفقات العمومية؟",
      "chnowa el délai mta3 règlement définitif ba3d réception définitive ?",
    ],
  },
  {
    id: "PASSATION",
    label: "Passation",
    labelAr: "الإبرام",
    icon: BookOpenCheck,
    examples: [
      "Un marché de travaux estimé à 350 000 DT TTC peut-il suivre la procédure simplifiée ?",
      "Ouverture des offres le 15/12/2026 : avant quelle date convoquer les membres de la commission d'ouverture ?",
      "Quelles pièces composent le dossier d'appel d'offres selon le décret ?",
    ],
  },
  {
    id: "EXECUTION",
    label: "Suivi d'exécution",
    labelAr: "متابعة التنفيذ",
    icon: Calculator,
    examples: [
      "Calcule les pénalités de retard du marché DEMO-AO-01/2026",
      "Décompte de travaux constaté le 02/11/2026 : date limite de mandatement ?",
      "Réception définitive le 10/09/2026 : quand soumettre le règlement définitif ?",
    ],
  },
  {
    id: "DIRECTION",
    label: "Direction Générale",
    labelAr: "الإدارة العامة",
    icon: Landmark,
    examples: [
      "Quels sont les marchés actuellement en retard ?",
      "Quels marchés présentent les risques les plus importants ?",
      "Prépare une synthèse de la situation des marchés pour la Direction Générale",
    ],
  },
];

interface ChatResponse {
  answer: string;
  sources: Source[];
  chatId: number;
  conversationId: number;
  noSource: boolean;
  majed?: MajedInfo;
}

/** Questions suggested when Majed is opened from a project page. */
function projectExamples(ref: string) {
  return [
    `Chnowa l'avancement w el retard mta3 projet ${ref} ?`,
    `Quelle est la situation d'exécution du marché ${ref} ?`,
    `Calcule les pénalités de retard du marché ${ref}`,
    `Quels documents ou informations manquent pour le suivi du marché ${ref} ?`,
  ];
}

export default function ChatPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Chargement…</p>}>
      <ChatWorkspace />
    </Suspense>
  );
}

function ChatWorkspace() {
  const { activeChatId, setActiveChatId, messages, setMessages, refreshChats } = useChat();
  const params = useSearchParams();
  const router = useRouter();
  // Project context (from a project page): sent to the backend as marcheId;
  // the orchestrator loads the project data within the user's scope.
  const contextId = Number(params.get("marcheId")) || null;
  const contextRef = params.get("ref") || (contextId ? `#${contextId}` : null);
  const initialQuestion = params.get("q");
  const { t, lang } = useI18n();
  const [isLoading, setIsLoading] = useState(false);
  const [assistant, setAssistant] = useState<AssistantId>("GENERAL");
  const current = ASSISTANTS.find((a) => a.id === assistant)!;
  const examples = contextRef ? projectExamples(contextRef) : current.examples;
  const lastContext = useRef<number | null>(null);
  const askedQuestion = useRef<string | null>(null);

  // Opening Majed from a project, or with a question, starts a new
  // conversation; removing ?q= from the URL afterwards does not reset it.
  useEffect(() => {
    const newContext = contextId !== null && lastContext.current !== contextId;
    const newQuestion = !!initialQuestion && askedQuestion.current !== initialQuestion;
    lastContext.current = contextId;
    if (!newContext && !newQuestion) return;
    setActiveChatId(null);
    setMessages([]);
    if (newQuestion && initialQuestion) {
      askedQuestion.current = initialQuestion;
      void sendMessage(initialQuestion, true);
      const keep = contextId ? `?marcheId=${contextId}&ref=${encodeURIComponent(contextRef ?? "")}` : "";
      router.replace(`/chat${keep}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextId, initialQuestion]);

  function clearContext() {
    router.replace("/chat");
  }

  async function sendMessage(message: string, fresh = false) {
    if (!message.trim() || isLoading) return;
    const chatId = fresh ? null : activeChatId;
    setMessages((prev) => [...prev, { role: "user", content: message }]);
    setIsLoading(true);

    try {
      const data = await apiRequest<ChatResponse>("/chat", {
        method: "POST",
        body: JSON.stringify({ message, chatId, assistant, language: lang, marcheId: contextId }),
      });
      const isNewChat = !chatId;
      setActiveChatId(data.chatId);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: data.answer,
          sources: data.sources ?? [],
          conversationId: data.conversationId,
          noSource: data.noSource,
          majed: data.majed ?? null,
        },
      ]);
      if (isNewChat) refreshChats();
    } catch (error) {
      setMessages((prev) => [...prev, { role: "assistant", content: errorMessage(error), error: true }]);
    } finally {
      setIsLoading(false);
    }
  }

  const selector = (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t("chat.assistant")}>
      {ASSISTANTS.map((a) => {
        const Icon = a.icon;
        const active = a.id === assistant;
        return (
          <button
            key={a.id}
            role="radio"
            aria-checked={active}
            onClick={() => setAssistant(a.id)}
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition ${
              active ? "border-afi-deep bg-afi-deep text-white" : "bg-white text-foreground hover:border-afi-deep"
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {lang === "fr" ? a.label : a.labelAr}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="-m-4 flex h-[calc(100vh-59px)] flex-col lg:-m-6">
      <div className="flex-1 overflow-y-auto">
        {messages.length === 0 ? (
          <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-center px-4 py-8">
            <h2 className="text-2xl font-bold text-afi-deep">{t("chat.welcome")}</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{t("chat.intro")}</p>

            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              {[
                { icon: BookOpenCheck, title: "Réponses sourcées", text: "Texte, article et version cités." },
                { icon: Calculator, title: "Calculs déterministes", text: "Délais, seuils et pénalités par règles versionnées." },
                { icon: ShieldCheck, title: "Validation humaine", text: "Aucune décision, signature ni paiement automatique." },
              ].map(({ icon: Icon, title, text }) => (
                <div key={title} className="rounded-lg border bg-white p-3">
                  <Icon className="h-5 w-5 text-afi-deep" />
                  <p className="mt-2 text-sm font-semibold">{title}</p>
                  <p className="text-xs text-muted-foreground">{text}</p>
                </div>
              ))}
            </div>

            <p className="mt-6 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("chat.assistant")}</p>
            <div className="mt-2">{selector}</div>

            <p className="mt-5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {contextRef ? `Questions sur le projet ${contextRef}` : t("chat.examples")}
            </p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {examples.map((s) => (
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
          <ChatWindow messages={messages} isLoading={isLoading} thinking={t("chat.thinking")} />
        )}
      </div>
      <div className="border-t bg-afi-mist/30">
        {contextId && (
          <div className="mx-auto flex w-full max-w-4xl items-center gap-2 px-4 pt-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-afi-ice bg-white px-2 py-1 text-afi-deep">
              <Briefcase className="h-3.5 w-3.5" />
              Contexte projet :
              <Link href={`/marches/${contextId}`} className="font-semibold hover:underline">{contextRef}</Link>
              <span className="text-muted-foreground">· données opérationnelles chargées par le backend selon vos droits</span>
            </span>
            <button onClick={clearContext} className="rounded p-1 text-muted-foreground hover:bg-muted" aria-label="Retirer le contexte projet" title="Retirer le contexte projet">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        {messages.length > 0 && <div className="mx-auto w-full max-w-4xl px-4 pt-2">{selector}</div>}
        <ChatInput
          onSend={sendMessage}
          disabled={isLoading}
          placeholder={t("chat.placeholder")}
          disclaimer={t("chat.disclaimer")}
        />
      </div>
    </div>
  );
}
