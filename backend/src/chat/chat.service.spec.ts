import {
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ChatService } from './chat.service';

const agent = {
  id: 1,
  email: 'agent@afi.test',
  name: 'Agent',
  role: 'AGENT' as const,
};

function setup(results: any[] | Error) {
  const db: any = {
    chat: {
      create: jest.fn().mockResolvedValue({ id: 10 }),
      findUnique: jest.fn().mockResolvedValue({ id: 10, userId: agent.id }),
    },
    conversation: {
      create: jest
        .fn()
        .mockImplementation(({ data }) => Promise.resolve({ id: 99, ...data })),
      findMany: jest.fn().mockResolvedValue([]),
    },
  };
  const documents: any = {
    searchDocuments:
      results instanceof Error
        ? jest.fn().mockRejectedValue(results)
        : jest.fn().mockResolvedValue({ query: 'q', results }),
  };
  const ai: any = {
    generateAnswer: jest.fn().mockResolvedValue('Réponse [S1]'),
  };
  return { service: new ChatService(documents, ai, db), db, ai };
}

const chunk = {
  chunkId: 5,
  documentId: 2,
  document: 'decret.pdf',
  title: 'Décret n° 2014-1039',
  article: 'Art. 50',
  content: 'Art. 50 - ... travaux de 200.000 à 500 000 dinars',
  score: 0.81234,
  sourceType: 'REGLEMENTAIRE',
  sourceTypeLabel: 'Texte réglementaire',
  legalStatus: 'EN_VIGUEUR',
  legalStatusLabel: 'En vigueur',
  reference: 'JORT n° 22',
  version: '2014',
  issuer: null,
  publishedAt: null,
  sourceUrl: null,
  validated: true,
};

describe('ChatService', () => {
  it('never calls the LLM when nothing relevant is retrieved', async () => {
    const { service, ai, db } = setup([]);
    const res = await service.getAnswer(agent, 'Quel est le délai X ?');
    expect(ai.generateAnswer).not.toHaveBeenCalled();
    expect(res.noSource).toBe(true);
    expect(res.answer).toContain('ne figure pas');
    expect(db.conversation.create.mock.calls[0][0].data.noSource).toBe(true);
  });

  it('answers in Arabic when the question is in Arabic and nothing is found', async () => {
    const { service } = setup([]);
    const res = await service.getAnswer(agent, 'ما هي آجال الصفقة؟');
    expect(res.answer).toMatch(/[؀-ۿ]/);
  });

  it('passes labelled sources to the LLM and stores them with the turn', async () => {
    const { service, ai, db } = setup([chunk]);
    const res = await service.getAnswer(
      agent,
      'Seuils procédure simplifiée travaux ?',
    );
    const [, sources] = ai.generateAnswer.mock.calls[0];
    expect(sources[0]).toMatchObject({
      key: 'S1',
      article: 'Art. 50',
      sourceTypeLabel: 'Texte réglementaire',
    });
    expect(res.sources[0].score).toBe(0.812);
    expect(db.conversation.create.mock.calls[0][0].data.sources).toHaveLength(
      1,
    );
  });

  it('reports retrieval failures as service unavailable, without leaving an empty chat', async () => {
    const { service, db } = setup(new Error('qdrant down'));
    await expect(service.getAnswer(agent, 'question')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(db.chat.create).not.toHaveBeenCalled();
  });

  it("refuses access to another user's chat", async () => {
    const { service, db } = setup([]);
    db.chat.findUnique.mockResolvedValue({ id: 10, userId: 2 });
    await expect(
      service.getAnswer(agent, 'question', 10),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
