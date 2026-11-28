import type { Language, LanguageInfo, Script } from '../contracts/agent.types';

/**
 * Deterministic language detection for French, Modern Standard Arabic and
 * Tunisian Arabic (Derja), written in Arabic or Latin script ("arabizi",
 * with digits 3/5/7/9 for ع/خ/ح/ق). No model call: the result must be
 * reproducible and testable.
 */

const ARABIC_CHAR = /[؀-ۿ]/g;
const LATIN_CHAR = /[A-Za-zÀ-ÿ]/g;

// Frequent Derja words in Arabic script (absent or rare in MSA).
const DERJA_ARABIC = [
  'شنوة',
  'شنوا',
  'شنية',
  'شنيا',
  'قداش',
  'قدّاش',
  'كيفاش',
  'علاش',
  'وقتاش',
  'وينو',
  'نحب',
  'نحبّ',
  'برشا',
  'برشة',
  'متاع',
  'متاعي',
  'متاعنا',
  'توا',
  'تو',
  'مازال',
  'فما',
  'ماثماش',
  'باش',
  'ياخي',
  'بالله',
  'اللي',
  'هاذي',
  'هاذا',
  'هوكا',
  'زادة',
  'خاطر',
  'يعطيك',
  'نجم',
  'تنجم',
  'ڨداش',
];

// Derja words in Latin script. Kept specific so French text is not misread.
const DERJA_LATIN = [
  'chnowa',
  'chnoua',
  'chnouwa',
  'chneya',
  'chniya',
  'chnia',
  '9adech',
  '9adeh',
  'qaddech',
  'kadech',
  'kifech',
  'kifach',
  '3lech',
  'alech',
  'wa9tech',
  'waqtech',
  'nheb',
  'n7eb',
  'n7ebb',
  'barcha',
  'barsha',
  'mte3',
  'mta3',
  'mte3na',
  'taw',
  'tawa',
  'mazel',
  'mezel',
  'famma',
  'fama',
  'bech',
  'besh',
  'ya3tik',
  'aychek',
  '3aychek',
  'brabi',
  'elli',
  'illi',
  'zeda',
  'zada',
  'yezzi',
  'najem',
  'nejem',
  'tnajem',
  'na3ref',
  '5ater',
  'chkoun',
];

// Small French stop-word list to recognise French sentences.
const FRENCH_WORDS = [
  'le',
  'la',
  'les',
  'des',
  'du',
  'de',
  'un',
  'une',
  'est',
  'sont',
  'quel',
  'quelle',
  'quels',
  'quelles',
  'pour',
  'dans',
  'avec',
  'sur',
  'et',
  'ou',
  'qui',
  'que',
  'quoi',
  'comment',
  'combien',
  'délai',
  'marché',
  'marchés',
];

function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}']+/u)
    .filter(Boolean);
}

export function detectLanguage(
  text: string,
  preferred?: Language | null,
): LanguageInfo {
  const input = text || '';
  const arabicCount = (input.match(ARABIC_CHAR) || []).length;
  const latinCount = (input.match(LATIN_CHAR) || []).length;
  const letters = arabicCount + latinCount;

  const script: Script =
    letters === 0
      ? 'latin'
      : arabicCount / letters > 0.7
        ? 'arabic'
        : latinCount / letters > 0.7
          ? 'latin'
          : 'mixed';

  const tokens = words(input);
  const derjaArabicHits = tokens.filter((w) =>
    DERJA_ARABIC.includes(w.replace(/^(و|ف|ب)/, '')),
  ).length;
  // Latin Derja: dictionary words, or arabizi tokens mixing letters and 3/5/7/9.
  const arabiziHits = tokens.filter(
    (w) => /[a-z]/.test(w) && /[2-9]/.test(w) && /^[a-z0-9]+$/.test(w),
  ).length;
  const derjaLatinHits =
    tokens.filter((w) => DERJA_LATIN.includes(w)).length + arabiziHits;
  const frenchHits = tokens.filter((w) => FRENCH_WORDS.includes(w)).length;

  let language: Language;
  let confidence: number;

  if (script === 'arabic') {
    language = derjaArabicHits > 0 ? 'tn' : 'ar';
    confidence = derjaArabicHits > 1 || derjaArabicHits === 0 ? 0.9 : 0.7;
  } else if (script === 'latin') {
    // "fama" or "win" alone inside a French sentence is not enough.
    const strongDerja = derjaLatinHits >= 2 || arabiziHits >= 1;
    language = strongDerja || derjaLatinHits > frenchHits ? 'tn' : 'fr';
    confidence = language === 'fr' && frenchHits > 0 ? 0.9 : 0.7;
    if (language === 'tn' && derjaLatinHits === 0) language = 'fr';
  } else {
    // Mixed French / Arabic script: Derja speakers often mix both.
    language =
      derjaArabicHits + derjaLatinHits > 0
        ? 'tn'
        : arabicCount >= latinCount
          ? 'ar'
          : 'fr';
    confidence = 0.6;
  }

  // An explicit choice in the interface wins when the text is ambiguous.
  if (preferred && confidence < 0.9) {
    language = preferred;
  }

  const templateLanguage: 'fr' | 'ar' =
    language === 'fr'
      ? 'fr'
      : language === 'ar'
        ? 'ar'
        : script === 'latin'
          ? 'fr'
          : 'ar';

  return { language, script, templateLanguage, confidence };
}

/** Lower-case, strip French accents and Arabic diacritics, convert digits. */
export function normalize(text: string): string {
  return (
    (text || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      // Arabic diacritics, tatweel, and the hamza/madda marks that NFD splits
      // off alef (أ → ا + U+0654).
      .replace(/[ً-ٰٕـ]/g, '')
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/[’`]/g, "'")
      .replace(/\s+/g, ' ')
      .trim()
  );
}
