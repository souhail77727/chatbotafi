"use client";

import { createContext, ReactNode, useCallback, useContext, useEffect, useSyncExternalStore } from "react";

export type UiLanguage = "fr" | "ar" | "tn";

const KEY = "majed_lang";
const EVENT = "majed:lang";

// Interface labels. Tunisian users get Arabic-script labels (RTL); Majed
// answers in the language of each question regardless of this choice.
const DICT = {
  fr: {
    "nav.assistant": "Assistant Majed",
    "nav.dashboard": "Tableau de bord",
    "nav.direction": "Direction Générale",
    "nav.marches": "Projets et marchés",
    "nav.alertes": "Alertes",
    "nav.validations": "Validations",
    "nav.documents": "Base documentaire",
    "nav.outils": "Outils de calcul",
    "nav.veille": "Veille ONMP",
    "nav.logs": "Journal d'audit",
    "nav.declarations": "Déclarations",
    "nav.profile": "Mon profil",
    "nav.group.pilotage": "Pilotage",
    "nav.group.suivi": "Suivi des projets",
    "nav.group.majed": "Majed IA",
    "nav.group.referentiel": "Référentiel",
    "nav.newQuestion": "Nouvelle question",
    "nav.chats": "Mes conversations",
    "nav.noChats": "Aucune conversation pour le moment.",
    "nav.logout": "Déconnexion",
    "chat.welcome": "Bonjour, je suis Majed",
    "chat.intro":
      "Assistant de l'AFI pour le cycle de vie des marchés publics. Je route votre demande vers l'assistant Passation, Suivi d'exécution ou Direction Générale, et je cite mes sources. Je prépare et je calcule ; les décisions restent humaines.",
    "chat.placeholder": "Posez votre question (français, العربية, tounsi)…",
    "chat.assistant": "Assistant",
    "chat.examples": "Exemples de questions",
    "chat.thinking": "Majed analyse votre demande…",
    "chat.disclaimer":
      "Majed est un outil d'assistance : il n'attribue, n'approuve, ne signe, ne notifie et ne paie rien. Toute décision reste du ressort des personnes habilitées.",
    "lang.label": "Langue",
  },
  ar: {
    "nav.assistant": "المساعد ماجد",
    "nav.dashboard": "لوحة المتابعة",
    "nav.direction": "الإدارة العامة",
    "nav.marches": "المشاريع والصفقات",
    "nav.alertes": "التنبيهات",
    "nav.validations": "المصادقات",
    "nav.documents": "القاعدة الوثائقية",
    "nav.outils": "أدوات الاحتساب",
    "nav.veille": "اليقظة",
    "nav.logs": "سجل التدقيق",
    "nav.declarations": "التصاريح",
    "nav.profile": "ملفي",
    "nav.group.pilotage": "القيادة",
    "nav.group.suivi": "متابعة المشاريع",
    "nav.group.majed": "ماجد",
    "nav.group.referentiel": "المرجع",
    "nav.newQuestion": "سؤال جديد",
    "nav.chats": "محادثاتي",
    "nav.noChats": "لا توجد محادثات بعد.",
    "nav.logout": "خروج",
    "chat.welcome": "مرحبا، أنا ماجد",
    "chat.intro":
      "مساعد الوكالة العقارية الصناعية لمتابعة دورة حياة الصفقات العمومية. أوجّه طلبك إلى مساعد الإبرام أو متابعة التنفيذ أو الإدارة العامة وأذكر مصادري. أُعِدّ وأحتسب، والقرار يبقى بشريا.",
    "chat.placeholder": "اطرح سؤالك (العربية، français، تونسي)…",
    "chat.assistant": "المساعد",
    "chat.examples": "أمثلة",
    "chat.thinking": "ماجد بصدد تحليل طلبك…",
    "chat.disclaimer":
      "ماجد أداة مساعدة: لا يسند ولا يصادق ولا يمضي ولا يبلّغ ولا يدفع. كل قرار يبقى من اختصاص الأشخاص المؤهلين.",
    "lang.label": "اللغة",
  },
} as const;

export type I18nKey = keyof (typeof DICT)["fr"];

interface LanguageContextType {
  lang: UiLanguage;
  dir: "ltr" | "rtl";
  setLang: (lang: UiLanguage) => void;
  t: (key: I18nKey) => string;
}

const LanguageContext = createContext<LanguageContextType | null>(null);

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export function useI18n() {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error("useI18n must be inside LanguageProvider");
  return ctx;
}

export default function LanguageProvider({ children }: { children: ReactNode }) {
  const stored = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(KEY),
    () => null,
  );
  const lang: UiLanguage = stored === "ar" || stored === "tn" ? stored : "fr";
  const dir = lang === "fr" ? "ltr" : "rtl";

  useEffect(() => {
    document.documentElement.lang = lang === "tn" ? "ar-TN" : lang;
    document.documentElement.dir = dir;
  }, [lang, dir]);

  const setLang = useCallback((l: UiLanguage) => {
    localStorage.setItem(KEY, l);
    window.dispatchEvent(new Event(EVENT));
  }, []);

  const t = useCallback((key: I18nKey) => DICT[lang === "fr" ? "fr" : "ar"][key] ?? DICT.fr[key], [lang]);

  return <LanguageContext.Provider value={{ lang, dir, setLang, t }}>{children}</LanguageContext.Provider>;
}
