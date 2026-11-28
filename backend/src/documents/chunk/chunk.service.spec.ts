import { ChunkService } from './chunk.service';

describe('ChunkService', () => {
  const service = new ChunkService();

  it('keeps each chunk inside one article and labels it', () => {
    const text = [
      'Décret n° 2014-1039 du 13 mars 2014.',
      'Art. 50 - Les marchés peuvent être passés selon une procédure simplifiée lorsque la valeur estimée varie de 200.000 dinars à 500 000 dinars pour les travaux.',
      '\fArt. 51 - L’acheteur public peut fixer les modalités de la procédure simplifiée en fonction de la nature de la commande.',
      'Article 53 (paragraphe 1, 2 et 3 nouveaux) - L’avis d’appel d’offres est publié sur le système d’achat public en ligne.',
    ].join('\n');

    const chunks = service.splitDocument(text);
    const articles = chunks.map((c) => c.article);

    expect(articles).toEqual([
      null,
      'Art. 50',
      'Art. 51',
      'Art. 53 (paragraphe 1, 2 et 3 nouveaux)',
    ]);
    expect(chunks[1].content).toContain('200.000 dinars à 500 000 dinars');
  });

  it('labels Arabic articles', () => {
    const chunks = service.splitDocument(
      'الفصل 50 - يتم إبرام صفقات الأشغال والتزود بمواد وخدمات والدراسات باعتماد الإجراءات المبسطة وذلك عندما تتراوح القيمة التقديرية للطلبات.',
    );
    expect(chunks[0].article).toBe('الفصل 50');
  });

  it('does not split "Art. 50" or decree numbers as sentences', () => {
    const chunks = service.splitDocument(
      'Selon l’art. 50 du décret n° 2014-1039, la commission d’achats spécifique examine les offres. '.repeat(
        3,
      ),
      80,
      0,
    );
    expect(chunks.every((c) => !/^\d/.test(c.content))).toBe(true);
  });

  it('keeps the legacy splitText API', () => {
    expect(
      service.splitText(
        'Première phrase assez longue pour être gardée. Deuxième phrase également assez longue.',
      ),
    ).toHaveLength(1);
  });
});
