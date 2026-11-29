/**
 * Fixed sentences of the deterministic answers, in French and Arabic.
 * Tunisian questions get Arabic templates when written in Arabic script and
 * French templates when written in Latin script (the LLM answers legal
 * questions in Derja itself). Calculation steps stay in French: they quote
 * the registry wording, which is the reference to validate.
 */
type Lang = 'fr' | 'ar';

const M = {
  humanValidation: {
    fr: 'Résultat d’aide à la décision : il doit être vérifié et validé par le service habilité avant tout usage.',
    ar: 'هذه النتيجة للمساعدة على اتخاذ القرار فقط، ويجب التثبت منها والمصادقة عليها من قبل المصلحة المختصة قبل أي استعمال.',
  },
  missingIntro: {
    fr: 'Je ne peux pas terminer ce calcul : les informations suivantes manquent.',
    ar: 'لا يمكنني إتمام هذا الاحتساب، إذ تنقص المعطيات التالية:',
  },
  needMarche: {
    fr: 'Précisez la référence du marché concerné (par exemple « AO-12/2026 »), ou ouvrez sa fiche dans « Marchés ».',
    ar: 'يرجى تحديد مرجع الصفقة المعنية (مثلا « AO-12/2026 ») أو فتح بطاقتها في قائمة الصفقات.',
  },
  noMarcheAccess: {
    fr: 'Votre profil ne donne pas accès aux données des marchés. Je peux seulement vous indiquer la règle applicable.',
    ar: 'لا يخوّل لك ملفك الاطلاع على معطيات الصفقات. يمكنني فقط بيان القاعدة المنطبقة.',
  },
  noData: {
    fr: 'Aucune donnée de marché n’est enregistrée dans votre périmètre. Les indicateurs ne peuvent pas être calculés : ils seront disponibles dès que les marchés seront saisis ou importés.',
    ar: 'لا توجد أي معطيات صفقات مسجلة في نطاقك، لذلك لا يمكن احتساب المؤشرات. ستكون متاحة بمجرد إدخال الصفقات أو توريدها.',
  },
  demoData: {
    fr: 'Attention : ces résultats portent sur des données de démonstration fictives, pas sur des marchés réels de l’AFI.',
    ar: 'تنبيه: هذه النتائج تخص معطيات تجريبية وهمية وليست صفقات حقيقية للوكالة.',
  },
  forbiddenPortfolio: {
    fr: 'Le pilotage du portefeuille des marchés est réservé à la Direction Générale et aux administrateurs.',
    ar: 'متابعة محفظة الصفقات مخصصة للإدارة العامة والمشرفين.',
  },
  reserved: {
    fr: 'Je ne peux pas exécuter cette action : {action} est une décision réservée à une personne habilitée (règle de non-substitution). Majed n’attribue, n’élimine, n’approuve, ne signe, ne notifie, ne paie et ne modifie aucun contrat.',
    ar: 'لا يمكنني القيام بهذا الإجراء: {action} قرار موكول حصريًا للشخص المؤهل (قاعدة عدم الحلول). لا يسند « ماجد » الصفقات ولا يقصي العروض ولا يصادق ولا يمضي ولا يبلّغ ولا يدفع ولا يعدّل أي عقد.',
  },
  reservedOffer: {
    fr: 'Je peux en revanche préparer un projet (rapport, tableau, courrier) portant la mention « Projet à valider », et l’adresser sous forme de demande de validation à la personne habilitée.',
    ar: 'في المقابل، يمكنني إعداد مشروع (تقرير أو جدول أو مراسلة) يحمل عبارة « مشروع للمصادقة » وإحالته في شكل طلب مصادقة إلى الشخص المؤهل.',
  },
  clarify: {
    fr: 'Pouvez-vous préciser votre demande ? Je peux par exemple répondre à une question réglementaire, vérifier un seuil (art. 50), calculer un délai, suivre l’exécution d’un marché ou préparer une synthèse du portefeuille.',
    ar: 'هل يمكنك توضيح طلبك؟ يمكنني مثلا الإجابة عن سؤال قانوني، أو التثبت من سقف (الفصل 50)، أو احتساب أجل، أو متابعة تنفيذ صفقة، أو إعداد ملخص لمحفظة الصفقات.',
  },
  routedNotice: {
    fr: 'Votre question relève de l’{assistant} : je l’ai orientée vers lui.',
    ar: 'سؤالك من اختصاص « {assistant} »، لذلك تمت إحالته إليه.',
  },
  natureMissing: {
    fr: 'Nature de la commande (travaux, fournitures, services ou études)',
    ar: 'طبيعة الطلب (أشغال، تزويد، خدمات أو دراسات)',
  },
  dateMissing: {
    fr: 'Date du fait générateur (par exemple la date d’ouverture des offres, au format JJ/MM/AAAA)',
    ar: 'تاريخ الواقعة المنشئة للأجل (مثلا تاريخ فتح العروض، بصيغة يوم/شهر/سنة)',
  },
  offerTool: {
    fr: 'Pour comparer des offres, saisissez-les dans l’outil « Comparaison des offres » (menu Outils) : Majed recalcule les totaux, signale les erreurs arithmétiques et les écarts, sans classer définitivement ni éliminer aucune offre.',
    ar: 'لمقارنة العروض، يرجى إدخالها في أداة « مقارنة العروض » (قائمة الأدوات): يعيد « ماجد » احتساب المجاميع ويشير إلى الأخطاء الحسابية والفوارق، دون ترتيب نهائي أو إقصاء أي عرض.',
  },
  checklistNote: {
    fr: 'Les modèles de dossiers et listes de pièces validés par l’AFI ne sont pas encore versés dans la base : la liste ci-dessus est tirée des textes réglementaires uniquement.',
    ar: 'لم يتم بعد إيداع نماذج الملفات وقوائم الوثائق المصادق عليها من الوكالة في القاعدة، لذا فالعناصر أعلاه مستخرجة من النصوص الترتيبية فقط.',
  },
};

export type MessageKey = keyof typeof M;

export function t(
  lang: Lang,
  key: MessageKey,
  params: Record<string, string> = {},
) {
  let s: string = M[key][lang] ?? M[key].fr;
  for (const [k, v] of Object.entries(params)) s = s.replace(`{${k}}`, v);
  return s;
}

export const RESERVED_LABELS: Record<string, { fr: string; ar: string }> = {
  ATTRIBUTION: { fr: 'l’attribution d’un marché', ar: 'إسناد الصفقة' },
  ELIMINATION: {
    fr: 'l’élimination d’une offre ou d’un candidat',
    ar: 'إقصاء عرض أو مترشح',
  },
  SIGNATURE: { fr: 'la signature', ar: 'الإمضاء' },
  APPROBATION: { fr: 'l’approbation', ar: 'المصادقة' },
  NOTIFICATION: { fr: 'la notification officielle', ar: 'التبليغ الرسمي' },
  PAIEMENT: { fr: 'le paiement', ar: 'الدفع' },
  MODIFICATION_CONTRAT: {
    fr: 'la modification ou la résiliation du contrat',
    ar: 'تعديل العقد أو فسخه',
  },
  RECEPTION: { fr: 'le prononcé de la réception', ar: 'التصريح بالاستلام' },
};

export function fmtDate(iso: string | null | undefined) {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export function fmtAmount(n: number | null | undefined) {
  return n == null
    ? '—'
    : `${n.toLocaleString('fr-FR', { maximumFractionDigits: 3 })} DT`;
}
