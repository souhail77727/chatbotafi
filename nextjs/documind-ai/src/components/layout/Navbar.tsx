"use client";

import { usePathname, useRouter } from "next/navigation";
import { LogOut, Menu, UserCircle } from "lucide-react";
import { useSession } from "@/components/providers/SessionProvider";
import AfiLogo from "@/components/brand/AfiLogo";

const TITLES: Record<string, string> = {
  "/chat": "Assistant Marchés Publics",
  "/dashboard": "Tableau de bord",
  "/documents": "Base documentaire",
  "/outils": "Vérification des seuils — article 50",
  "/logs": "Journal d'audit",
};

export default function Navbar({ onMenu }: { onMenu: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useSession();

  return (
    <header className="shrink-0 bg-white">
      <div className="flex h-14 items-center justify-between gap-3 px-4 lg:px-6">
        <div className="flex min-w-0 items-center gap-3">
          {/* On small screens the sidebar is hidden: keep the logo visible top left */}
          <AfiLogo height={34} className="shrink-0 lg:hidden" />
          <button onClick={onMenu} className="rounded-md p-1.5 text-muted-foreground lg:hidden" aria-label="Ouvrir le menu">
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-base font-bold text-afi-deep">{TITLES[pathname] ?? "AFI"}</h1>
            <p className="hidden truncate text-xs text-muted-foreground sm:block">
              Agence Foncière Industrielle · الوكالة العقارية الصناعية
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="hidden items-center gap-2 text-sm sm:flex">
            <UserCircle className="h-5 w-5 text-afi-deep" />
            <span className="font-medium">{user?.name}</span>
            <span className="rounded bg-afi-mist px-1.5 py-0.5 text-xs text-afi-deep">
              {user?.role === "ADMIN" ? "Administrateur" : "Agent"}
            </span>
          </div>
          <button
            onClick={() => {
              logout();
              router.replace("/login");
            }}
            className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">Déconnexion</span>
          </button>
        </div>
      </div>
      <div className="afi-strip" />
    </header>
  );
}
