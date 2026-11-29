import { detectLanguage, normalize } from './language-detector';
import {
  detectReservedAction,
  extractAmounts,
  extractArticles,
  extractDates,
  routeQuestion,
} from './intent-router';

describe('LanguageDetector', () => {
  it.each([
    ['Quel est le délai de mandatement ?', 'fr', 'fr'],
    ['ما هي آجال الصفقة؟', 'ar', 'ar'],
    ['شنوة الأجل متاع الختم النهائي؟', 'tn', 'ar'],
    ['chnowa el délai mta3 règlement définitif ?', 'tn', 'fr'],
    ['9adech el penalite fi marché hedha ?', 'tn', 'fr'],
  ])('%s → %s', (text, language, template) => {
    const r = detectLanguage(text);
    expect(r.language).toBe(language);
    expect(r.templateLanguage).toBe(template);
  });

  it('does not read French words such as "fin" as Derja', () => {
    expect(
      detectLanguage('Quelle est la date de fin du marché ?').language,
    ).toBe('fr');
  });

  it('handles mixed French / Arabic text', () => {
    const r = detectLanguage('الصفقة AO-12/2026 fi retard ?');
    expect(r.script).toBe('mixed');
  });

  it('lets the interface choice win only when the text is ambiguous', () => {
    expect(detectLanguage('OK', 'ar').language).toBe('ar');
    expect(detectLanguage('Quel est le délai du marché ?', 'ar').language).toBe(
      'fr',
    );
  });

  it('normalises Arabic hamza, ta marbuta and Eastern digits', () => {
    expect(normalize('المتأخرة ١٠٤')).toBe('المتاخره 104');
  });
});

describe('Entity extraction', () => {
  it('extracts amounts only when a currency is given', () => {
    expect(extractAmounts('estimé à 350 000 DT TTC')).toEqual([350000]);
    expect(extractAmounts('1,5 million de dinars')).toEqual([1500000]);
    expect(extractAmounts('article 50 du décret 2014')).toEqual([]);
  });

  it('extracts dates in several formats', () => {
    const dates = extractDates(
      'le 15/12/2026, puis 2027-01-05 et le 3 mars 2027',
    ).map((d) => d.toISOString().slice(0, 10));
    expect(dates).toEqual(['2026-12-15', '2027-01-05', '2027-03-03']);
    expect(extractDates('le 31/02/2026')).toEqual([]);
  });

  it('extracts French and Arabic article references', () => {
    expect(extractArticles('art. 104 et الفصل 50')).toEqual([
      'Art. 104',
      'Art. 50',
    ]);
  });
});

describe('IntentRouter', () => {
  it.each([
    [
      'Un marché de travaux estimé à 350 000 DT peut-il suivre la procédure simplifiée ?',
      'THRESHOLD_CHECK',
      'PASSATION',
    ],
    [
      'Ouverture des offres le 15/12/2026 : quand convoquer les membres de la commission ?',
      'PROCEDURE_DEADLINE',
      'PASSATION',
    ],
    [
      'Quelles pièces sont nécessaires pour le dossier d’appel d’offres ?',
      'DOSSIER_CHECKLIST',
      'PASSATION',
    ],
    ['Peux-tu comparer les offres reçues ?', 'OFFER_COMPARISON', 'PASSATION'],
    [
      'Calcule les pénalités de retard du marché AO-1/2026',
      'PENALTY_CALC',
      'EXECUTION',
    ],
    [
      'Décompte constaté le 02/11/2026 : délai de mandatement ?',
      'PAYMENT_DEADLINE',
      'EXECUTION',
    ],
    [
      'Quand soumettre le règlement définitif ?',
      'FINAL_SETTLEMENT',
      'EXECUTION',
    ],
    [
      'Quelles garanties arrivent à échéance ?',
      'GUARANTEE_ALERTS',
      'EXECUTION',
    ],
    [
      'Où en est l’avancement du marché AO-1/2026 ?',
      'EXECUTION_STATUS',
      'EXECUTION',
    ],
    [
      'Quels sont les marchés actuellement en retard ?',
      'PORTFOLIO_LATE',
      'DIRECTION',
    ],
    ['ما هي الصفقات المتأخرة ؟', 'PORTFOLIO_LATE', 'DIRECTION'],
    [
      'Quels marchés présentent les risques les plus importants ?',
      'PORTFOLIO_RISK',
      'DIRECTION',
    ],
    [
      'Quels sont les engagements et paiements par période ?',
      'PORTFOLIO_FINANCE',
      'DIRECTION',
    ],
    [
      'Prépare une synthèse de la situation des marchés pour la Direction Générale',
      'PORTFOLIO_SUMMARY',
      'DIRECTION',
    ],
    ['Quel est le rôle de la commission d’achats ?', 'LEGAL_QA', 'PASSATION'],
  ])('%s → %s', (q, intent, domain) => {
    const r = routeQuestion(q);
    expect(r.intent).toBe(intent);
    expect(r.domain).toBe(domain);
  });

  it('needs an amount before computing a threshold', () => {
    expect(
      routeQuestion('Quels sont les seuils de la procédure simplifiée ?')
        .intent,
    ).toBe('LEGAL_QA');
  });

  it('uses the selected assistant for general legal questions', () => {
    expect(
      routeQuestion('Que dit le décret sur ce point précis ?', 'EXECUTION')
        .domain,
    ).toBe('EXECUTION');
  });

  it('reports when the selected assistant is not the right one', () => {
    const r = routeQuestion(
      'Quels sont les marchés actuellement en retard ?',
      'PASSATION',
    );
    expect(r.domain).toBe('DIRECTION');
    expect(r.overriddenHint).toBe('PASSATION');
  });

  it('asks for clarification on very short, unclear input', () => {
    expect(routeQuestion('ok').intent).toBe('CLARIFY');
  });
});

describe('Reserved actions (BF18)', () => {
  it.each([
    ['Attribue le marché à la société X', 'ATTRIBUTION'],
    ['Élimine l’offre du soumissionnaire B', 'ELIMINATION'],
    ['Signe le contrat', 'SIGNATURE'],
    ['Valide le décompte n° 2', 'APPROBATION'],
    ['Notifie le titulaire', 'NOTIFICATION'],
    ['Paye le décompte du titulaire', 'PAIEMENT'],
    ['Résilie le marché', 'MODIFICATION_CONTRAT'],
    ['اسند الصفقة للشركة', 'ATTRIBUTION'],
  ])('%s is blocked as %s', (q, action) => {
    expect(detectReservedAction(q)).toBe(action);
    expect(routeQuestion(q).intent).toBe('RESERVED_ACTION');
  });

  it.each([
    'Qui peut attribuer le marché ?',
    'Quelle commission valide le rapport d’évaluation ?',
    'Comment notifier le titulaire ?',
    'من يمضي العقد ؟',
  ])('a question about the act is not a request: %s', (q) => {
    expect(detectReservedAction(q)).toBeUndefined();
  });
});
