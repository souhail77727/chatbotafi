"use client";

import { ReactNode, createContext, useCallback, useContext, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Sidebar from "./Sidebar";
import Navbar from "./Navbar";
import { apiRequest } from "@/lib/api";
import { useSession } from "@/components/providers/SessionProvider";
import type { ChatSummary, ConversationTurn, Message } from "@/lib/types";

export type { Message };

interface ChatContextType {
  activeChatId: number | null;
  setActiveChatId: (id: number | null) => void;
  messages: Message[];
  setMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  chats: ChatSummary[];
  refreshChats: () => Promise<void>;
  createNewChat: () => void;
  loadChat: (id: number) => Promise<void>;
  deleteChat: (id: number) => Promise<void>;
}

const ChatContext = createContext<ChatContextType | null>(null);

export function useChat() {
  const context = useContext(ChatContext);
  if (!context) throw new Error("useChat must be inside MainLayout");
  return context;
}

export default function MainLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, ready } = useSession();

  const [activeChatId, setActiveChatId] = useState<number | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    if (ready && !user) router.replace("/login");
  }, [ready, user, router]);

  // Close the mobile menu when the route changes.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setMobileNavOpen(false);
  }

  const refreshChats = useCallback(async () => {
    try {
      setChats(await apiRequest<ChatSummary[]>("/chat/chats"));
    } catch (error) {
      console.error("Failed loading chats", error);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    apiRequest<ChatSummary[]>("/chat/chats")
      .then((data) => {
        if (!cancelled) setChats(data);
      })
      .catch((error) => console.error("Failed loading chats", error));
    return () => {
      cancelled = true;
    };
  }, [user]);

  function createNewChat() {
    // The chat itself is created by the backend with the first question.
    setActiveChatId(null);
    setMessages([]);
    router.push("/chat");
  }

  async function loadChat(id: number) {
    const history = await apiRequest<ConversationTurn[]>(`/chat/history/${id}`);
    const formatted: Message[] = [];
    for (const turn of history) {
      formatted.push({ role: "user", content: turn.question });
      formatted.push({
        role: "assistant",
        content: turn.answer,
        sources: turn.sources ?? [],
        conversationId: turn.id,
        noSource: turn.noSource,
        flagged: turn.flagged,
        majed: turn.majed ?? null,
      });
    }
    setActiveChatId(id);
    setMessages(formatted);
    router.push("/chat");
  }

  async function deleteChat(id: number) {
    await apiRequest(`/chat/${id}`, { method: "DELETE" });
    if (activeChatId === id) {
      setActiveChatId(null);
      setMessages([]);
    }
    await refreshChats();
  }

  if (!ready || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
        Chargement…
      </div>
    );
  }

  return (
    <ChatContext.Provider
      value={{
        activeChatId,
        setActiveChatId,
        messages,
        setMessages,
        chats,
        refreshChats,
        createNewChat,
        loadChat,
        deleteChat,
      }}
    >
      <div className="flex h-screen overflow-hidden">
        <Sidebar open={mobileNavOpen} onClose={() => setMobileNavOpen(false)} />
        <div className="flex min-w-0 flex-1 flex-col">
          <Navbar onMenu={() => setMobileNavOpen(true)} />
          <main className="flex-1 overflow-y-auto bg-afi-mist/30 p-4 lg:p-6">{children}</main>
        </div>
      </div>
    </ChatContext.Provider>
  );
}
