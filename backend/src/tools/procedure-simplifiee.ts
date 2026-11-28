/**
 * Deterministic check of the simplified-procedure thresholds (article 50 of
 * décret n° 2014-1039). Required by BF04: thresholds must not depend on the
 * generative model. Values are parameters, to be validated by AFI against the
 * consolidated version applicable on the date of the procedure.
 */

export type Nature = 'TRAVAUX' | 'FOURNITURES' | 'SERVICES' | 'ETUDES';

export interface ThresholdRule {
  id: string;
  label: string;
  min: number;
  max: number;
}

export const ARTICLE_50_SOURCE = {
  text: 'Décret n° 2014-1039 du 13 mars 2014 portant réglementation des marchés publics',
  article: 'Art. 50',
  version:
    'Texte publié au JORT n° 22 du 18 mars 2014 (le décret n° 2018-416 ne modifie pas l’article 50)',
  status:
    'Paramètre à valider par l’administrateur juridique AFI sur la version consolidée applicable',
};

export const ARTICLE_50_RULES: Record<string, ThresholdRule> = {
  TRAVAUX: { id: 'TRAVAUX', label: 'Travaux', min: 200_000, max: 500_000 },
  TIC: {
    id: 'TIC',
    label:
      'Études et fournitures de biens ou services dans le secteur informatique et des technologies de la communication',
    min: 100_000,
    max: 200_000,
  },
  FOURNITURES_AUTRES: {
    id: 'FOURNITURES_AUTRES',
    label: 'Fournitures de biens ou de services dans les autres secteurs',
    min: 100_000,
    max: 300_000,
  },
  ETUDES_AUTRES: {
    id: 'ETUDES_AUTRES',
    label: 'Études dans les autres secteurs',
    min: 50_000,
    max: 100_000,
  },
};

export type Article50Result =
  'ELIGIBLE' | 'SOUS_LE_SEUIL' | 'AU_DESSUS_DU_PLAFOND';

export function classify(nature: Nature, secteurTic: boolean): ThresholdRule {
  if (nature === 'TRAVAUX') return ARTICLE_50_RULES.TRAVAUX;
  if (secteurTic) return ARTICLE_50_RULES.TIC;
  if (nature === 'ETUDES') return ARTICLE_50_RULES.ETUDES_AUTRES;
  return ARTICLE_50_RULES.FOURNITURES_AUTRES;
}

export function checkArticle50(input: {
  nature: Nature;
  secteurTic: boolean;
  montantTTC: number;
}) {
  const rule = classify(input.nature, input.secteurTic);
  const amount = input.montantTTC;

  // "varie de X à Y dinars": both bounds treated as included. The exact
  // treatment of the bounds must be confirmed by AFI (critère de recette).
  let result: Article50Result;
  if (amount < rule.min) result = 'SOUS_LE_SEUIL';
  else if (amount > rule.max) result = 'AU_DESSUS_DU_PLAFOND';
  else result = 'ELIGIBLE';

  const fmt = (n: number) => `${n.toLocaleString('fr-FR')} DT`;
  const explanation = {
    ELIGIBLE: `La valeur estimée de ${fmt(amount)} TTC se situe dans la fourchette de l’article 50 pour la catégorie « ${rule.label} » (${fmt(rule.min)} à ${fmt(rule.max)} TTC). Le marché peut relever de la procédure simplifiée, sous réserve des modalités de l’article 51 (commission d’achats spécifique, manuel de procédures, publicité).`,
    SOUS_LE_SEUIL: `La valeur estimée de ${fmt(amount)} TTC est inférieure au seuil bas de l’article 50 pour la catégorie « ${rule.label} » (${fmt(rule.min)} TTC). L’article 50 ne s’applique pas : les règles applicables aux commandes sous ce seuil doivent être vérifiées dans les textes en vigueur.`,
    AU_DESSUS_DU_PLAFOND: `La valeur estimée de ${fmt(amount)} TTC dépasse le plafond de l’article 50 pour la catégorie « ${rule.label} » (${fmt(rule.max)} TTC). La procédure simplifiée n’est pas applicable sur ce fondement : la procédure applicable (notamment l’appel d’offres, art. 52 et suivants) doit être déterminée par le service des marchés.`,
  }[result];

  return {
    result,
    category: rule,
    montantTTC: amount,
    explanation,
    calculation: `${fmt(rule.min)} ≤ montant ≤ ${fmt(rule.max)} ? → ${fmt(amount)} : ${result}`,
    source: ARTICLE_50_SOURCE,
    warnings: [
      'Aide à la décision uniquement : le choix de la procédure relève de l’acheteur public (BF18).',
      'La catégorie doit être déterminée sur la nature réelle de la commande et non sur son seul intitulé.',
      'Vérifier l’absence de fractionnement artificiel du besoin (principes de l’article 6).',
      'Traitement des bornes (montant exactement égal au seuil) à confirmer par l’AFI.',
    ],
  };
}
