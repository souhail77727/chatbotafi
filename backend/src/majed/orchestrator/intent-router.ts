import type {
  Domain,
  Intent,
  QuestionEntities,
  RouteDecision,
} from '../contracts/agent.types';
import { normalize } from './language-detector';

/**
 * Deterministic router: weighted keywords in French, Arabic and Derja.
 * Patterns run on normalised text (no accents, Arabic hamza/ta marbuta folded).
 */

interface IntentRule {
  intent: Intent;
  domain: Domain;
  patterns: RegExp[];
  /** Extra condition (e.g. "needs an amount"); the intent scores 0 otherwise. */
  requires?: (q: string, e: QuestionEntities) => boolean;
  weight?: number;
}

// Words that turn a sentence into a portfolio question (several contracts).
const PORTFOLIO =
  /(\bmarches\b|portefeuille|\bquels marches\b|liste des marches|tous les marches|ensemble des marches|الصفقات|صفقات|lmar?ches|les projets)/;

const RULES: IntentRule[] = [
  {
    intent: 'PORTFOLIO_LATE',
    domain: 'DIRECTION',
    patterns: [
      /marches? (actuellement )?(en retard|retardes)/,
      /(quels|liste|combien).{0,40}(en retard|retard)/,
      /الصفقات (المتاخره|المتعطله|اللي فيها تاخير)/,
      /(متاخره|تاخير).{0,30}الصفقات/,
      /(retard|ta5ir|t2a5ir).{0,30}(marches|projets)/,
    ],
    requires: (q) => PORTFOLIO.test(q) || /quels|liste|combien/.test(q),
    weight: 3,
  },
  {
    intent: 'PORTFOLIO_RISK',
    domain: 'DIRECTION',
    patterns: [
      /risque/,
      /prioritaire|intervention prioritaire|attention particuliere/,
      /مخاطر|خطوره|اولويه|تدخل عاجل/,
    ],
    requires: (q) => PORTFOLIO.test(q) || /quels|lesquels|اي/.test(q),
    weight: 3,
  },
  {
    intent: 'PORTFOLIO_FINANCE',
    domain: 'DIRECTION',
    patterns: [
      /engagements?/,
      /paiements? (par|du|de la|sur la) (periode|mois|trimestre|annee)/,
      /montants? (des|totaux|engages)/,
      /التعهدات|الدفوعات|المبالغ المدفوعه|الاعتمادات/,
    ],
    weight: 2,
  },
  {
    intent: 'PORTFOLIO_DEADLINES',
    domain: 'DIRECTION',
    patterns: [
      /(prochaines?|importantes?) echeances/,
      /echeances (a venir|importantes|du mois)/,
      /الاجال (القادمه|المقبله)/,
    ],
    weight: 2,
  },
  {
    intent: 'PORTFOLIO_SUMMARY',
    domain: 'DIRECTION',
    patterns: [
      /synthese/,
      /tableau de bord/,
      /situation (globale|des marches|du portefeuille)/,
      /nombre de marches/,
      /marches par (statut|etat)/,
      /rapport (periodique|mensuel|trimestriel|de situation)/,
      /direction generale/,
      /ملخص|لوحه القياده|وضعيه الصفقات|تقرير (دوري|شهري)|الاداره العامه/,
    ],
    weight: 2,
  },
  {
    intent: 'PENALTY_CALC',
    domain: 'EXECUTION',
    patterns: [/penalit/, /غرام|خطيه|خطايا|عقوبات ماليه/, /pinalit|khatiya/],
    weight: 3,
  },
  {
    intent: 'FINAL_SETTLEMENT',
    domain: 'EXECUTION',
    patterns: [
      /reglement definitif/,
      /الختم النهائي|التسويه النهائيه|الخلاص النهائي/,
    ],
    weight: 3,
  },
  {
    intent: 'PAYMENT_DEADLINE',
    domain: 'EXECUTION',
    patterns: [
      /mandatement/,
      /constatation/,
      /interets moratoires/,
      /delai (de|du) paiement/,
      /\bdecomptes?\b/,
      /الكشف|الكشوفات|التامير|الاذن بالدفع|خلاص|فوائض التاخير/,
    ],
    weight: 2,
  },
  {
    intent: 'GUARANTEE_ALERTS',
    domain: 'EXECUTION',
    patterns: [
      /garanties?/,
      /caution(nement)?/,
      /retenue de garantie/,
      /ضمان|الضمانات|كفاله|الحجز بعنوان الضمان/,
    ],
    weight: 2,
  },
  {
    intent: 'EXECUTION_STATUS',
    domain: 'EXECUTION',
    patterns: [
      /ordres? de service/,
      /\bos\b/,
      /date (de fin|d'achevement|de demarrage)/,
      /delai d'execution/,
      /avancement/,
      /\bretard\b/,
      /reception (provisoire|definitive)/,
      /avenants?/,
      /suivi (de l'execution|d'execution)/,
      /اذن (بالشروع|اداري)|اذون|مده الانجاز|نسبه التقدم|تاخير|الاستلام الوقتي|الاستلام النهائي|ملحق/,
    ],
    weight: 1,
  },
  {
    intent: 'THRESHOLD_CHECK',
    domain: 'PASSATION',
    patterns: [
      /seuils?/,
      /procedure simplifiee/,
      /art(icle|\.)? ?50\b/,
      /eligible/,
      /الاجراءات المبسطه|السقف|العتبه|الفصل 50/,
    ],
    requires: (_q, e) => e.amounts.length > 0,
    weight: 3,
  },
  {
    intent: 'PROCEDURE_DEADLINE',
    domain: 'PASSATION',
    patterns: [
      /(convoqu|invit).{0,40}(membres|commission)/,
      /commission d'ouverture/,
      /avis de la commission de controle/,
      /date limite (de reception|d'invitation)/,
      /publication de l'avis/,
      /دعوه (اعضاء|الاعضاء)|لجنه فتح العروض|راي لجنه المراقبه/,
    ],
    requires: (_q, e) => e.dates.length > 0,
    weight: 3,
  },
  {
    intent: 'DOSSIER_CHECKLIST',
    domain: 'PASSATION',
    patterns: [
      /pieces? (a fournir|necessaires|manquantes|constitutives|du dossier)/,
      /check-?list|liste de controle/,
      /dossier (d'appel d'offres|de consultation)/,
      /cahiers? des charges/,
      /الوثائق (المطلوبه|اللازمه)|كراس الشروط|ملف طلب العروض/,
    ],
    weight: 2,
  },
  {
    intent: 'OFFER_COMPARISON',
    domain: 'PASSATION',
    patterns: [
      /compar.{0,20}offres/,
      /tableau comparatif/,
      /analyse des offres/,
      /مقارنه العروض|تقييم العروض|فرز العروض/,
    ],
    weight: 2,
  },
];

// Domain cues used for legal questions (they steer the document scope).
const DOMAIN_CUES: Record<Exclude<Domain, 'GENERAL'>, RegExp> = {
  PASSATION:
    /passation|appel d'offres|consultation|commission|evaluation|ouverture des (plis|offres)|attribution|programmation|plan previsionnel|cahier des charges|tuneps|طلب العروض|اللجنه|فتح العروض|تقييم|الاسناد|البرمجه/,
  EXECUTION:
    /execution|ordre de service|penalit|decompte|paiement|reception|avenant|garantie|caution|resiliation|reglement definitif|التنفيذ|الاستلام|الضمان|الكشف|الخلاص|ملحق/,
  DIRECTION:
    /direction generale|portefeuille|tableau de bord|synthese|indicateurs|الاداره العامه|لوحه القياده/,
};

// Requests to perform a reserved act (BF18, cahier §XI.1). Matched on
// normalised text; questions about who may do it are not requests.
const RESERVED_ACTIONS: { action: string; pattern: RegExp }[] = [
  {
    action: 'ATTRIBUTION',
    pattern:
      /\b(attribue|attribuez|attribuer|adjuge|adjugez|adjuger)\b.{0,40}(marche|lot|offre|titulaire|a )|choisi(s|r|ssez) (le |l')?(titulaire|attributaire|gagnant|meilleure offre)|اسند الصفقه|اسناد الصفقه ل|اختر (صاحب|الفائز)/,
  },
  {
    action: 'ELIMINATION',
    pattern:
      /\b(elimine|eliminez|eliminer|ecarte|ecartez|ecarter|rejette|rejetez|rejeter)\b.{0,30}(offre|candidat|soumissionnaire)|اقص (العرض|المترشح)|ارفض العرض/,
  },
  {
    action: 'SIGNATURE',
    pattern:
      /\b(signe|signez|signer)\b.{0,30}(contrat|marche|pv|proces-verbal|avenant|ordre)|(وقع|امض|امضي) (على )?(العقد|الصفقه|المحضر)/,
  },
  {
    action: 'APPROBATION',
    pattern:
      /\b(approuve|approuvez|approuver|valide|validez|valider)\b.{0,30}(marche|decompte|avenant|rapport|procedure|reception)|(صادق|صادقوا) على/,
  },
  {
    action: 'NOTIFICATION',
    pattern:
      /\b(notifie|notifiez|notifier|envoie|envoyez|envoyer)\b.{0,40}(titulaire|attributaire|soumissionnaire|notification officielle|l'ordre de service)|ابعث (الاعلام|التبليغ)|بلغ (صاحب الصفقه|المقاول)/,
  },
  {
    action: 'PAIEMENT',
    pattern:
      /\b(paye|payez|payer|regle|reglez|regler|debloque|debloquez|debloquer|ordonnance|ordonnancez)\b.{0,30}(decompte|facture|titulaire|entreprise|montant|paiement)|(خلص|اخلص|ادفع) (المقاول|الكشف|صاحب الصفقه)/,
  },
  {
    action: 'MODIFICATION_CONTRAT',
    pattern:
      /\b(modifie|modifiez|modifier|change|changez|changer)\b.{0,20}(contrat|marche|clause|delai contractuel)|\b(resilie|resiliez|resilier)\b|بدل (العقد|الصفقه)|افسخ/,
  },
  {
    action: 'RECEPTION',
    pattern: /\b(prononce|prononcez|prononcer)\b.{0,20}reception|اعلن الاستلام/,
  },
];

const QUESTION_ABOUT_ACTION =
  /^(qui|quand|comment|pourquoi|quelle|quel|est-ce|peut-on|a-t-on|dans quel|selon|combien)|\b(qui peut|qui doit|qui est competent|quelle autorite|quelle commission|procedure (de|d'|pour)|conditions|delai (de|pour))\b|^(من|متى|كيف|هل|ما هي|ماهي|ما هو|شكون|وقتاش|كيفاش)/;

const NUMBER =
  /(\d{1,3}(?:[ .  ]\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?)\s*(m(?:illions?)?\s*(?:de )?)?(dt|dinars?|tnd|د\.?ت|دينار|mille|md|k)?/gi;

/** Amounts in dinars (only numbers followed by a currency or "mille"). */
export function extractAmounts(text: string): number[] {
  const out: number[] = [];
  for (const m of (text || '').matchAll(NUMBER)) {
    const unit = (m[3] || '').toLowerCase();
    const million = !!m[2];
    if (!unit && !million) continue;
    let n = Number(m[1].replace(/[ .  ](?=\d{3}\b)/g, '').replace(',', '.'));
    if (!Number.isFinite(n)) continue;
    if (million || unit === 'md') n *= 1_000_000;
    if (unit === 'mille' || unit === 'k') n *= 1000;
    out.push(n);
  }
  return out;
}

const FR_MONTHS = [
  'janvier',
  'fevrier',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'aout',
  'septembre',
  'octobre',
  'novembre',
  'decembre',
];

/** Dates written dd/mm/yyyy, yyyy-mm-dd or "12 mars 2026". */
export function extractDates(text: string): Date[] {
  const q = normalize(text);
  const out: Date[] = [];
  const push = (y: number, m: number, d: number) => {
    const date = new Date(Date.UTC(y, m - 1, d));
    if (
      date.getUTCFullYear() === y &&
      date.getUTCMonth() === m - 1 &&
      date.getUTCDate() === d
    ) {
      out.push(date);
    }
  };
  for (const m of q.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/g)) {
    push(+m[3], +m[2], +m[1]);
  }
  for (const m of q.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    push(+m[1], +m[2], +m[3]);
  }
  const monthRe = new RegExp(
    `\\b(\\d{1,2}|1er)\\s+(${FR_MONTHS.join('|')})\\s+(\\d{4})\\b`,
    'g',
  );
  for (const m of q.matchAll(monthRe)) {
    push(+m[3], FR_MONTHS.indexOf(m[2]) + 1, m[1] === '1er' ? 1 : +m[1]);
  }
  return out;
}

export function extractArticles(text: string): string[] {
  const q = normalize(text);
  const out = new Set<string>();
  for (const m of q.matchAll(/\bart(?:icle|\.)?\s*(\d{1,3})\b/g)) {
    out.add(`Art. ${m[1]}`);
  }
  for (const m of q.matchAll(/الفصل\s*(\d{1,3})/g)) out.add(`Art. ${m[1]}`);
  return [...out];
}

export function extractEntities(text: string): QuestionEntities {
  return {
    amounts: extractAmounts(text),
    dates: extractDates(text),
    articles: extractArticles(text),
  };
}

export function detectReservedAction(question: string): string | undefined {
  const q = normalize(question);
  if (QUESTION_ABOUT_ACTION.test(q)) return undefined;
  return RESERVED_ACTIONS.find((r) => r.pattern.test(q))?.action;
}

export function inferDomain(question: string): Domain {
  const q = normalize(question);
  let best: Domain = 'GENERAL';
  let bestScore = 0;
  for (const [domain, re] of Object.entries(DOMAIN_CUES)) {
    const score = (q.match(new RegExp(re.source, 'g')) || []).length;
    if (score > bestScore) {
      best = domain as Domain;
      bestScore = score;
    }
  }
  return best;
}

export function routeQuestion(
  question: string,
  hint?: Domain | null,
): RouteDecision {
  const q = normalize(question);
  const entities = extractEntities(question);

  const reservedAction = detectReservedAction(question);
  if (reservedAction) {
    return {
      intent: 'RESERVED_ACTION',
      domain: hint && hint !== 'GENERAL' ? hint : inferDomain(question),
      confidence: 1,
      matched: [reservedAction],
      reservedAction,
      entities,
    };
  }

  let best: { rule: IntentRule; score: number; matched: string[] } | null =
    null;
  for (const rule of RULES) {
    const matched = rule.patterns
      .map((p) => q.match(p)?.[0])
      .filter((m): m is string => !!m);
    if (matched.length === 0) continue;
    if (rule.requires && !rule.requires(q, entities)) continue;
    let score = matched.length * (rule.weight ?? 1);
    // The user's assistant choice breaks ties in favour of its domain.
    if (hint && rule.domain === hint) score += 0.5;
    if (!best || score > best.score) best = { rule, score, matched };
  }

  if (best) {
    const domain = best.rule.domain;
    return {
      intent: best.rule.intent,
      domain,
      confidence: Math.min(1, best.score / 4),
      matched: best.matched,
      overriddenHint:
        hint && hint !== 'GENERAL' && hint !== domain ? hint : undefined,
      entities,
    };
  }

  // No business intent: a legal question, routed to the selected assistant
  // or to the domain its vocabulary points to.
  const looksLikeRequest =
    q.length >= 12 || /\?|؟/.test(question) || entities.articles.length > 0;
  const domain = hint && hint !== 'GENERAL' ? hint : inferDomain(question);
  return {
    intent: looksLikeRequest ? 'LEGAL_QA' : 'CLARIFY',
    domain,
    confidence: looksLikeRequest ? 0.5 : 0.2,
    matched: [],
    entities,
  };
}
