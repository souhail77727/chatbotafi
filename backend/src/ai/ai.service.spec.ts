import { AiService } from './ai.service';

describe('AiService prompt', () => {
  const service = new AiService({
    get: (key: string) =>
      key === 'OPENROUTER_API_KEY' ? 'test-key' : undefined,
  } as any);

  it('states the non-substitution and grounding rules', () => {
    const prompt = service.systemPrompt();
    expect(prompt).toContain('UNIQUEMENT à partir des extraits');
    expect(prompt).toContain('ne signes pas');
    expect(prompt).toContain('Document de démonstration');
    expect(prompt).toContain('arabe');
  });

  it('forces Arabic answers for Arabic questions only', () => {
    expect(service.languageInstruction('ما هي آجال الصفقة؟')).toContain(
      'arabe',
    );
    expect(service.languageInstruction('Quel est le délai ?')).toBe('');
  });

  it('labels each context block with its source type, status and article', () => {
    const context = service.buildContext([
      {
        key: 'S1',
        title: 'Décret n° 2014-1039',
        article: 'Art. 104',
        sourceTypeLabel: 'Texte réglementaire',
        legalStatusLabel: 'En vigueur',
        reference: 'JORT n° 22',
        version: null,
        validated: false,
        content: '90 jours',
      },
    ]);
    expect(context).toContain('[S1]');
    expect(context).toContain('Article : Art. 104');
    expect(context).toContain('Texte réglementaire');
    expect(context).toContain('(non validé)');
  });
});
