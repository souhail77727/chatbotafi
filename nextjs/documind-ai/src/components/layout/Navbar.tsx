"use client";

import { usePathname, useRouter } from "next/navigation";
import { LogOut, Menu, UserCircle } from "lucide-react";
import { useSession } from "@/components/providers/SessionProvider";
import AfiLogo from "@/components/brand/AfiLogo";
import { useI18n, type UiLanguage } from "@/components/providers/LanguageProvider";
import { ROLE_LABELS } from "@/lib/types";

const TITLES: Record<string, string> = {
  "/chat": "Majed — Assistant Marchés Publics",
  "/dashboard": "Tableau de bord d'utilisation",
  "/direction": "Pilotage — Direction Générale",
  "/marches": "Suivi des marchés",
  "/alertes": "Alertes et échéances",
  "/validations": "Demandes de validation humaine",
  "/documents": "Base documentaire",
  "/outils": "Outils de calcul déterministes",
  "/veille": "Veille ONMP / HAICOP",
  "/logs": "Journal d'audit",
};

export default function Navbar({ onMenu }: { onMenu: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useSession();
  const { lang, setLang, t } = useI18n();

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
            <h1 className="truncate text-base font-bold text-afi-deep">{TITLES[pathname] ?? TITLES[`/${pathname.split("/")[1]}`] ?? "Majed"}</h1>
            <p className="hidden truncate text-xs text-muted-foreground sm:block">
              Agence Foncière Industrielle · الوكالة العقارية الصناعية
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={lang}
            onChange={(e) => setLang(e.target.value as UiLanguage)}
            className="rounded-md border bg-white px-1.5 py-1 text-xs"
            aria-label={t("lang.label")}
          >
            <option value="fr">Français</option>
            <option value="ar">العربية</option>
            <option value="tn">تونسي</option>
          </select>
          <div className="hidden items-center gap-2 text-sm sm:flex">
            <UserCircle className="h-5 w-5 text-afi-deep" />
            <span className="font-medium">{user?.name}</span>
            <span className="rounded bg-afi-mist px-1.5 py-0.5 text-xs text-afi-deep">
              {user ? ROLE_LABELS[user.role] ?? user.role : ""}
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
            <span className="hidden sm:inline">{t("nav.logout")}</span>
          </button>
        </div>
      </div>
      <div className="afi-strip" />
    </header>
  );
}
