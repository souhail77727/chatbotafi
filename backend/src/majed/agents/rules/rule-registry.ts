import type { RuleSource } from '../../contracts/agent.types';
import type { DayUnit } from './calendar';

/**
 * Versioned registry of the deadline rules used by Majed. Each value comes
 * from a text indexed in the knowledge base (checked against the JORT text of
 * décret n° 2014-1039 and against décret n° 2018-416, which does not modify
 * these articles) or is explicitly marked as blocked until AFI supplies the
 * source. A rule is "À valider" until an AFI legal administrator validates
 * its version (table RuleValidation).
 *
 * Changing a value means adding a new version, never editing one in place.
 */

const DECRET_2014 =
  'Décret n° 2014-1039 du 13 mars 2014 portant réglementation des marchés publics';
const VERSION_2014 =
  'Texte publié au JORT n° 22 du 18 mars 2014 ; article non modifié par le décret n° 2018-416 (vérification sur la version consolidée à faire par l’AFI)';
const DECRET_2018 =
  'Décret gouvernemental n° 2018-416 du 11 mai 2018 modifiant le décret n° 2014-1039';

export type Direction = 'AFTER' | 'BEFORE';

export interface DeadlineRule {
  code: string;
  version: string;
  label: string;
  phase: 'PASSATION' | 'EXECUTION';
  source: RuleSource;
  /** Event that starts the period, as written in the text. */
  trigger: string;
  days: number;
  unit: DayUnit;
  direction: Direction;
  /** "au minimum" (minimum notice) or "maximum" (deadline to respect). */
  nature: 'DELAI_MAXIMUM' | 'DELAI_MINIMUM';
  notes?: string[];
  /** Set when the rule cannot be applied yet (missing or unvalidated source). */
  blocked?: string;
  /** Alternative duration for a case described by the text. */
  variants?: { key: string; label: string; days: number }[];
}

export const DEADLINE_RULES: DeadlineRule[] = [
  {
    code: 'PUBLICATION_AVIS_AO',
    version: '2018-416',
    label:
      'Publication de l’avis d’appel à la concurrence avant la date limite de réception des offres',
    phase: 'PASSATION',
    source: {
      text: DECRET_2018,
      article: 'Art. 53 (paragraphes 1 à 3 nouveaux)',
      version: 'Texte publié au JORT (décret modificatif)',
      kind: 'REGLEMENTAIRE',
    },
    trigger: 'Date limite de réception des offres',
    days: 30,
    unit: 'NON_PRECISE',
    direction: 'BEFORE',
    nature: 'DELAI_MINIMUM',
    variants: [
      {
        key: 'URGENCE',
        label: 'Urgence dûment justifiée (délai ramené à 15 jours)',
        days: 15,
      },
    ],
  },
  {
    code: 'CONVOCATION_COMMISSION_OUVERTURE',
    version: '2014',
    label: 'Invitation des membres de la commission d’ouverture des offres',
    phase: 'PASSATION',
    source: {
      text: DECRET_2014,
      article: 'Art. 58',
      version: VERSION_2014,
      kind: 'REGLEMENTAIRE',
    },
    trigger: 'Date de l’ouverture des offres',
    days: 3,
    unit: 'OUVRABLES',
    direction: 'BEFORE',
    nature: 'DELAI_MINIMUM',
  },
  {
    code: 'CONVOCATION_COMMISSION_ACHATS_PS',
    version: 'A_FOURNIR',
    label:
      'Invitation des membres de la commission d’achats spécifique aux marchés à procédure simplifiée',
    phase: 'PASSATION',
    source: {
      text: 'Version modifiée de l’article 51 citée par le cahier des charges AFI',
      article: 'Art. 51',
      version: 'Non disponible dans la base documentaire',
      kind: 'REGLEMENTAIRE',
    },
    trigger: 'Date de l’ouverture des offres',
    days: 3,
    unit: 'OUVRABLES',
    direction: 'BEFORE',
    nature: 'DELAI_MINIMUM',
    blocked:
      'Le texte de l’article 51 indexé (JORT 2014) ne prévoit pas ce délai et exige la présence de tous les membres. La version modifiée citée par le cahier des charges AFI doit être versée et validée avant d’activer cette règle.',
  },
  {
    code: 'AVIS_COMMISSION_CONTROLE',
    version: '2014',
    label:
      'Notification de l’avis de la commission de contrôle des marchés sur le rapport d’évaluation',
    phase: 'PASSATION',
    source: {
      text: DECRET_2014,
      article: 'Art. 72',
      version: VERSION_2014,
      kind: 'REGLEMENTAIRE',
    },
    trigger:
      'Réception du dossier complet (avec tous les documents et éclaircissements nécessaires)',
    days: 20,
    unit: 'NON_PRECISE',
    direction: 'AFTER',
    nature: 'DELAI_MAXIMUM',
    notes: [
      'La complétude du dossier doit être constatée et datée par un agent habilité.',
    ],
  },
  {
    code: 'RAPPORT_EVALUATION_INTERNE',
    version: 'A_FOURNIR',
    label:
      'Établissement / transmission du rapport d’évaluation (délai interne AFI)',
    phase: 'PASSATION',
    source: {
      text: 'Note de la Direction Générale de l’AFI (référence à fournir)',
      version: 'Non disponible',
      kind: 'INTERNE_AFI',
    },
    trigger:
      'Réception ou transfert du dossier complet par le secrétariat compétent',
    days: 15,
    unit: 'OUVRABLES',
    direction: 'AFTER',
    nature: 'DELAI_MAXIMUM',
    blocked:
      'Délai interne de 15 jours ouvrables cité par le cahier des charges : activable uniquement après versement et validation de la note de la Direction Générale. Ce n’est pas un délai du décret n° 2014-1039.',
  },
  {
    code: 'CONSTATATION_DECOMPTE_TRAVAUX',
    version: '2014',
    label:
      'Constatation et acceptation du projet de décompte provisoire (marchés de travaux)',
    phase: 'EXECUTION',
    source: {
      text: DECRET_2014,
      article: 'Art. 101',
      version: VERSION_2014,
      kind: 'REGLEMENTAIRE',
    },
    trigger:
      'Terme fixé par le marché, ou à défaut date de la demande du titulaire',
    days: 8,
    unit: 'NON_PRECISE',
    direction: 'AFTER',
    nature: 'DELAI_MAXIMUM',
    notes: [
      'Le retard ouvre droit à des intérêts moratoires au profit du titulaire (art. 101).',
    ],
  },
  {
    code: 'CONSTATATION_FOURNITURES_SERVICES',
    version: '2014',
    label: 'Constatation des prestations (fournitures de biens et services)',
    phase: 'EXECUTION',
    source: {
      text: DECRET_2014,
      article: 'Art. 101',
      version: VERSION_2014,
      kind: 'REGLEMENTAIRE',
    },
    trigger: 'Date de livraison des biens ou services',
    days: 15,
    unit: 'NON_PRECISE',
    direction: 'AFTER',
    nature: 'DELAI_MAXIMUM',
  },
  {
    code: 'NOTIFICATION_MOTIFS_REFUS',
    version: '2014',
    label:
      'Notification au titulaire des motifs empêchant l’acompte ou le paiement pour solde',
    phase: 'EXECUTION',
    source: {
      text: DECRET_2014,
      article: 'Art. 102',
      version: VERSION_2014,
      kind: 'REGLEMENTAIRE',
    },
    trigger: 'Date de constatation',
    days: 15,
    unit: 'NON_PRECISE',
    direction: 'AFTER',
    nature: 'DELAI_MAXIMUM',
  },
  {
    code: 'MANDATEMENT',
    version: '2014',
    label: 'Mandatement des sommes dues (ou acte qui en tient lieu)',
    phase: 'EXECUTION',
    source: {
      text: DECRET_2014,
      article: 'Art. 103',
      version: VERSION_2014,
      kind: 'REGLEMENTAIRE',
    },
    trigger:
      'Constatation des droits à acompte ou paiement pour solde, ou régularisation du dossier (art. 102)',
    days: 30,
    unit: 'NON_PRECISE',
    direction: 'AFTER',
    nature: 'DELAI_MAXIMUM',
    variants: [
      {
        key: 'BATIMENTS_CIVILS_MOD',
        label: 'Bâtiments civils réalisés par le maître d’ouvrage délégué',
        days: 45,
      },
    ],
    notes: [
      'À défaut, intérêts moratoires de plein droit au taux moyen du marché monétaire publié par la BCT (art. 103).',
    ],
  },
  {
    code: 'PAIEMENT_COMPTABLE',
    version: '2014',
    label: 'Paiement par le comptable public ou l’agent habilité',
    phase: 'EXECUTION',
    source: {
      text: DECRET_2014,
      article: 'Art. 103',
      version: VERSION_2014,
      kind: 'REGLEMENTAIRE',
    },
    trigger:
      'Réception de l’ordre de paiement (sous réserve de toutes les pièces justificatives)',
    days: 15,
    unit: 'NON_PRECISE',
    direction: 'AFTER',
    nature: 'DELAI_MAXIMUM',
  },
  {
    code: 'REGLEMENT_DEFINITIF_SOUMISSION',
    version: '2014',
    label:
      'Soumission du règlement définitif à la commission de contrôle des marchés compétente',
    phase: 'EXECUTION',
    source: {
      text: DECRET_2014,
      article: 'Art. 104',
      version: VERSION_2014,
      kind: 'REGLEMENTAIRE',
    },
    trigger: 'Réception définitive des prestations',
    days: 90,
    unit: 'NON_PRECISE',
    direction: 'AFTER',
    nature: 'DELAI_MAXIMUM',
  },
  {
    code: 'REGLEMENT_DEFINITIF_EXAMEN',
    version: '2014',
    label:
      'Examen du dossier de règlement définitif par la commission de contrôle',
    phase: 'EXECUTION',
    source: {
      text: DECRET_2014,
      article: 'Art. 104',
      version: VERSION_2014,
      kind: 'REGLEMENTAIRE',
    },
    trigger:
      'Réception de toutes les pièces et éclaircissements requis par la commission',
    days: 20,
    unit: 'NON_PRECISE',
    direction: 'AFTER',
    nature: 'DELAI_MAXIMUM',
  },
];

/** Default ceiling of delay penalties when the contract does not derogate. */
export const PENALTY_CEILING_RULE = {
  code: 'PLAFOND_PENALITES',
  version: '2014',
  rate: 0.05,
  source: {
    text: DECRET_2014,
    article: 'Art. 171',
    version: VERSION_2014,
    kind: 'REGLEMENTAIRE',
  } as RuleSource,
  wording:
    'Le montant des pénalités pour retard ne peut pas dépasser 5 % du montant définitif du marché tant qu’il n’y est pas dérogé par les cahiers des charges.',
};

/** Indicative alert parameters: management settings, not legal deadlines. */
export const ALERT_PARAMETERS = {
  GUARANTEE_REMINDER_DAYS: {
    value: 30,
    source: {
      text: 'Paramètre de pilotage Majed (modifiable, à confirmer par l’AFI)',
      version: '1',
      kind: 'INDICATIF',
    } as RuleSource,
  },
  DEADLINE_REMINDER_DAYS: {
    value: 5,
    source: {
      text: 'Paramètre de rappel cité à titre d’exemple par le cahier des charges AFI (§VI)',
      version: '1',
      kind: 'INDICATIF',
    } as RuleSource,
  },
  PROGRESS_GAP_POINTS: {
    value: 10,
    source: {
      text: 'Paramètre de pilotage Majed : écart avancement prévu / réel signalé (à confirmer par l’AFI)',
      version: '1',
      kind: 'INDICATIF',
    } as RuleSource,
  },
};

export function findRule(code: string): DeadlineRule | undefined {
  return DEADLINE_RULES.find((r) => r.code === code);
}
