"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  Briefcase,
  Calculator,
  ClipboardCheck,
  FilePenLine,
  FileText,
  Landmark,
  Radar,
  LayoutDashboard,
  MessageSquare,
  Plus,
  ScrollText,
  Trash2,
  UserCircle,
  X,
} from "lucide-react";
import { useChat } from "./MainLayout";
import { useSession } from "@/components/providers/SessionProvider";
import AfiLogo from "@/components/brand/AfiLogo";
import { useI18n, type I18nKey } from "@/components/providers/LanguageProvider";
import type { Role } from "@/lib/types";

// roles: who sees the entry (the backend enforces the same rules).
// Super Admin = ADMIN; AFI agents = MARCHES / EXECUTION / FINANCE / AGENT;
// Admin Expert DG = DIRECTION (see docs/MAJED_FRONTEND_MVP.md §3).
const ALL: Role[] = ["ADMIN", "AGENT", "DIRECTION", "MARCHES", "EXECUTION", "FINANCE"];
const OPS: Role[] = ["ADMIN", "DIRECTION", "MARCHES", "EXECUTION", "FINANCE"];
type Item = { key: I18nKey; href: string; icon: typeof Bell; roles: Role[] };
const groups: { key: I18nKey; items: Item[] }[] = [
  {
    key: "nav.group.pilotage",
    items: [
      { key: "nav.dashboard", href: "/dashboard", icon: LayoutDashboard, roles: ALL },
      { key: "nav.direction", href: "/direction", icon: Landmark, roles: ["ADMIN", "DIRECTION"] },
    ],
  },
  {
    key: "nav.group.suivi",
    items: [
      { key: "nav.marches", href: "/marches", icon: Briefcase, roles: OPS },
      { key: "nav.declarations", href: "/declarations", icon: FilePenLine, roles: OPS },
      { key: "nav.alertes", href: "/alertes", icon: Bell, roles: OPS },
      { key: "nav.validations", href: "/validations", icon: ClipboardCheck, roles: OPS },
    ],
  },
  {
    key: "nav.group.majed",
    items: [
      { key: "nav.assistant", href: "/chat", icon: MessageSquare, roles: ALL },
      { key: "nav.outils", href: "/outils", icon: Calculator, roles: ALL },
    ],
  },
  {
    key: "nav.group.referentiel",
    items: [
      { key: "nav.documents", href: "/documents", icon: FileText, roles: ALL },
      { key: "nav.veille", href: "/veille", icon: Radar, roles: ["ADMIN"] },
      { key: "nav.logs", href: "/logs", icon: ScrollText, roles: ["ADMIN"] },
      { key: "nav.profile", href: "/profil", icon: UserCircle, roles: ALL },
    ],
  },
];

export default function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const pathname = usePathname();
  const { user } = useSession();
  const { createNewChat, loadChat, deleteChat, activeChatId, chats } = useChat();
  const { t, dir } = useI18n();

  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-black/30 lg:hidden" onClick={onClose} />}
      <aside
        className={`fixed inset-y-0 start-0 z-40 flex w-72 flex-col border-e border-sidebar-border bg-sidebar transition-transform lg:static lg:translate-x-0 ${
          open ? "translate-x-0" : dir === "rtl" ? "translate-x-full" : "-translate-x-full"
        }`}
      >
        {/* Logo: top left, on white, with its clear space */}
        <div className="flex items-start justify-between bg-white px-4 pt-3 pb-2">
          <Link href="/dashboard" aria-label="Accueil">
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
            {t("nav.newQuestion")}
          </button>
        </div>

        <nav className="mt-3 space-y-3 px-3" aria-label="Navigation principale">
          {groups.map((group) => {
            const items = group.items.filter((item) => !!user && item.roles.includes(user.role));
            if (items.length === 0) return null;
            return (
              <div key={group.key}>
                <p className="mb-1 px-3 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">{t(group.key)}</p>
                <div className="space-y-0.5">
                  {items.map((item) => {
                    const Icon = item.icon;
                    const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        aria-current={active ? "page" : undefined}
                        className={`flex items-center gap-3 rounded-md px-3 py-1.5 text-sm transition ${
                          active
                            ? "bg-afi-mist font-semibold text-afi-deep"
                            : "text-muted-foreground hover:bg-muted hover:text-foreground"
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                        {t(item.key)}
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="mt-5 flex-1 overflow-y-auto px-3 pb-4">
          <p className="mb-2 px-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("nav.chats")}
          </p>
          {chats.length === 0 ? (
            <p className="px-3 text-xs text-muted-foreground">{t("nav.noChats")}</p>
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
                    className="ms-1 rounded p-1 text-muted-foreground opacity-0 transition group-hover:opacity-100 hover:text-destructive focus:opacity-100"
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
