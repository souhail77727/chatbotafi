"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bell, LogOut, Menu, UserCircle } from "lucide-react";
import { listAlerts } from "@/lib/operations";
import { useSession } from "@/components/providers/SessionProvider";
import AfiLogo from "@/components/brand/AfiLogo";
import { useI18n, type UiLanguage } from "@/components/providers/LanguageProvider";
import { ROLE_LABELS } from "@/lib/types";

const TITLES: Record<string, string> = {
  "/chat": "Majed — Assistant Marchés Publics",
  "/dashboard": "Tableau de bord",
  "/declarations": "Déclarations de travaux réalisés",
  "/declarations/nouvelle": "Nouvelle déclaration",
  "/profil": "Mon profil",
  "/direction": "Pilotage — Direction Générale",
  "/marches": "Projets et marchés",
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
  const canSeeAlerts = !!user && user.role !== "AGENT";
  const [openAlerts, setOpenAlerts] = useState<number | null>(null);

  // Notifications = open alerts returned by GET /alerts (no separate
  // notification endpoint exists). Refreshed on navigation.
  useEffect(() => {
    if (!canSeeAlerts) return;
    let cancelled = false;
    listAlerts("OPEN")
      .then((a) => !cancelled && setOpenAlerts(a.length))
      .catch(() => !cancelled && setOpenAlerts(null));
    return () => {
      cancelled = true;
    };
  }, [canSeeAlerts, pathname]);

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
            <h1 className="truncate text-base font-bold text-afi-deep">{TITLES[pathname] ?? (pathname.startsWith("/marches/") ? "Détail du projet" : undefined) ?? TITLES[`/${pathname.split("/")[1]}`] ?? "Majed"}</h1>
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
          {canSeeAlerts && (
            <Link
              href="/alertes"
              className="relative rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label={openAlerts ? `${openAlerts} alerte(s) ouverte(s)` : "Alertes"}
              title="Alertes ouvertes"
            >
              <Bell className="h-5 w-5" />
              {!!openAlerts && (
                <span className="absolute -end-0.5 -top-0.5 min-w-4 rounded-full bg-destructive px-1 text-center text-[10px] font-bold leading-4 text-white">
                  {openAlerts > 99 ? "99+" : openAlerts}
                </span>
              )}
            </Link>
          )}
          <Link href="/profil" className="hidden items-center gap-2 rounded-md px-1 text-sm hover:bg-muted sm:flex">
            <UserCircle className="h-5 w-5 text-afi-deep" />
            <span className="font-medium">{user?.name}</span>
            <span className="rounded bg-afi-mist px-1.5 py-0.5 text-xs text-afi-deep">
              {user ? ROLE_LABELS[user.role] ?? user.role : ""}
            </span>
          </Link>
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
