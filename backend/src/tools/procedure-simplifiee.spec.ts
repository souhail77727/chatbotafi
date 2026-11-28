import { checkArticle50 } from './procedure-simplifiee';

// Recette: "Les quatre catégories de l'article 50 sont correctement
// identifiées et testées aux bornes."
describe('Article 50 thresholds', () => {
  const cases: [string, any, number, string][] = [
    [
      'travaux below',
      { nature: 'TRAVAUX', secteurTic: false },
      199_999,
      'SOUS_LE_SEUIL',
    ],
    [
      'travaux min bound',
      { nature: 'TRAVAUX', secteurTic: false },
      200_000,
      'ELIGIBLE',
    ],
    [
      'travaux max bound',
      { nature: 'TRAVAUX', secteurTic: false },
      500_000,
      'ELIGIBLE',
    ],
    [
      'travaux above',
      { nature: 'TRAVAUX', secteurTic: false },
      500_001,
      'AU_DESSUS_DU_PLAFOND',
    ],
    [
      'TIC below',
      { nature: 'FOURNITURES', secteurTic: true },
      99_999,
      'SOUS_LE_SEUIL',
    ],
    ['TIC min', { nature: 'SERVICES', secteurTic: true }, 100_000, 'ELIGIBLE'],
    [
      'TIC études max',
      { nature: 'ETUDES', secteurTic: true },
      200_000,
      'ELIGIBLE',
    ],
    [
      'TIC above',
      { nature: 'FOURNITURES', secteurTic: true },
      200_001,
      'AU_DESSUS_DU_PLAFOND',
    ],
    [
      'fournitures min',
      { nature: 'FOURNITURES', secteurTic: false },
      100_000,
      'ELIGIBLE',
    ],
    [
      'services max',
      { nature: 'SERVICES', secteurTic: false },
      300_000,
      'ELIGIBLE',
    ],
    [
      'fournitures above',
      { nature: 'FOURNITURES', secteurTic: false },
      300_001,
      'AU_DESSUS_DU_PLAFOND',
    ],
    [
      'études below',
      { nature: 'ETUDES', secteurTic: false },
      49_999,
      'SOUS_LE_SEUIL',
    ],
    ['études min', { nature: 'ETUDES', secteurTic: false }, 50_000, 'ELIGIBLE'],
    [
      'études max',
      { nature: 'ETUDES', secteurTic: false },
      100_000,
      'ELIGIBLE',
    ],
    [
      'études above',
      { nature: 'ETUDES', secteurTic: false },
      100_001,
      'AU_DESSUS_DU_PLAFOND',
    ],
  ];

  it.each(cases)('%s', (_name, input, montantTTC, expected) => {
    expect(checkArticle50({ ...input, montantTTC }).result).toBe(expected);
  });

  it('always returns its legal source and the human-decision warning', () => {
    const r = checkArticle50({
      nature: 'TRAVAUX',
      secteurTic: false,
      montantTTC: 300_000,
    });
    expect(r.source.article).toBe('Art. 50');
    expect(r.warnings.join(' ')).toContain('acheteur public');
  });
});
