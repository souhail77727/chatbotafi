// Source qualification required by the AFI cahier des charges (section II,
// BF03, BF17): the assistant must never present a source above its rank.

export const SOURCE_TYPES = {
  REGLEMENTAIRE: 'Texte réglementaire',
  DOCTRINE_ONMP: 'Doctrine / éclairage ONMP-HAICOP',
  INTERNE_AFI: 'Règle interne AFI',
  CONTRACTUEL: 'Document contractuel',
  DEMONSTRATION: 'Document de démonstration (non officiel)',
} as const;

export const LEGAL_STATUSES = {
  EN_VIGUEUR: 'En vigueur',
  MODIFIE: 'Modifié',
  ABROGE: 'Abrogé',
  REMPLACE: 'Remplacé',
  PROJET: 'Projet',
  NON_CONFIRME: 'Non confirmé',
} as const;

export const ASSISTANT_SCOPES = [
  'Général',
  'Passation des marchés',
  'Suivi de l’exécution',
  'Direction Générale',
] as const;

export type SourceType = keyof typeof SOURCE_TYPES;
export type LegalStatus = keyof typeof LEGAL_STATUSES;

export interface DocumentMetadataInput {
  product?: string;
  sourceType?: string;
  title?: string;
  reference?: string;
  issuer?: string;
  publishedAt?: string;
  effectiveAt?: string;
  version?: string;
  legalStatus?: string;
  sourceUrl?: string;
}

function emptyToNull(value?: string | null) {
  const v = typeof value === 'string' ? value.trim() : value;
  return v ? v : null;
}

function toDate(value?: string) {
  const v = emptyToNull(value);
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Sanitise metadata coming from a multipart form or JSON body. */
export function parseMetadata(input: DocumentMetadataInput = {}) {
  const sourceType = (input.sourceType || '').toUpperCase();
  const legalStatus = (input.legalStatus || '').toUpperCase();
  const product = emptyToNull(input.product);

  return {
    sourceType: sourceType in SOURCE_TYPES ? sourceType : 'DEMONSTRATION',
    legalStatus: legalStatus in LEGAL_STATUSES ? legalStatus : 'NON_CONFIRME',
    product:
      product && (ASSISTANT_SCOPES as readonly string[]).includes(product)
        ? product
        : 'Général',
    title: emptyToNull(input.title),
    reference: emptyToNull(input.reference),
    issuer: emptyToNull(input.issuer),
    version: emptyToNull(input.version),
    sourceUrl: emptyToNull(input.sourceUrl),
    publishedAt: toDate(input.publishedAt),
    effectiveAt: toDate(input.effectiveAt),
  };
}
