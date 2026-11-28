"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Calculator,
  FileText,
  LayoutDashboard,
  MessageSquare,
  Plus,
  ScrollText,
  Trash2,
  X,
} from "lucide-react";
import { useChat } from "./MainLayout";
import { useSession } from "@/components/providers/SessionProvider";
import AfiLogo from "@/components/brand/AfiLogo";

const menuItems = [
  { name: "Assistant", href: "/chat", icon: MessageSquare, admin: false },
  { name: "Tableau de bord", href: "/dashboard", icon: LayoutDashboard, admin: false },
  { name: "Base documentaire", href: "/documents", icon: FileText, admin: false },
  { name: "Seuils art. 50", href: "/outils", icon: Calculator, admin: false },
  { name: "Journal d'audit", href: "/logs", icon: ScrollText, admin: true },
];

export default function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const pathname = usePathname();
  const { user } = useSession();
  const { createNewChat, loadChat, deleteChat, activeChatId, chats } = useChat();

  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-black/30 lg:hidden" onClick={onClose} />}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-sidebar-border bg-sidebar transition-transform lg:static lg:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {/* Logo: top left, on white, with its clear space */}
        <div className="flex items-start justify-between bg-white px-4 pt-3 pb-2">
          <Link href="/chat" aria-label="Accueil de l'assistant">
            <AfiLogo height={56} />
          </Link>
          <button onClick={onClose} className="rounded-md p-1 text-muted-foreground lg:hidden" aria-label="Fermer le menu">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="px-4 pt-3">
          <button
            onClick={createNewChat}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground transition hover:bg-afi-ocean focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="h-4 w-4" />
            Nouvelle question
          </button>
        </div>

        <nav className="mt-4 space-y-1 px-3" aria-label="Navigation principale">
          {menuItems
            .filter((item) => !item.admin || user?.role === "ADMIN")
            .map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition ${
                    active
                      ? "bg-afi-mist font-semibold text-afi-deep"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {item.name}
                </Link>
              );
            })}
        </nav>

        <div className="mt-5 flex-1 overflow-y-auto px-3 pb-4">
          <p className="mb-2 px-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Mes conversations
          </p>
          {chats.length === 0 ? (
            <p className="px-3 text-xs text-muted-foreground">Aucune conversation pour le moment.</p>
          ) : (
            <ul className="space-y-0.5">
              {chats.map((chat) => (
                <li
                  key={chat.id}
                  className={`group flex items-center rounded-lg px-3 py-1.5 ${
                    activeChatId === chat.id ? "bg-afi-mist" : "hover:bg-muted"
                  }`}
                >
                  <button
                    onClick={() => loadChat(chat.id)}
                    dir="auto"
                    className="flex-1 truncate text-start text-sm text-foreground"
                    title={chat.title}
                  >
                    {chat.title}
                  </button>
                  <button
                    onClick={() => {
                      if (confirm("Supprimer cette conversation ?")) deleteChat(chat.id);
                    }}
                    className="ml-1 rounded p-1 text-muted-foreground opacity-0 transition group-hover:opacity-100 hover:text-destructive focus:opacity-100"
                    aria-label="Supprimer la conversation"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </>
  );
}
