import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { SecurityAgent } from './security/security.agent';
import { canDecide, hasCapability } from './security/permissions';
import {
  LegalRagAgent,
  RetrievalUnavailableError,
} from './legal/legal-rag.agent';
import { DocumentIntelligenceAgent } from './documents/document-intelligence.agent';
import { ChunkService } from '../../documents/chunk/chunk.service';
import { digestHtml, MonitoringAgent } from './monitoring/monitoring.agent';
import { AnalyticsAgent } from './analytics/analytics.agent';

const user = (role: any, id = 1, direction: string | null = null) => ({
  id,
  email: `${role}@afi.test`,
  name: role,
  role,
  direction,
});

describe('Security agent', () => {
  it('applies the role matrix', () => {
    expect(hasCapability('AGENT', 'LEGAL_QA')).toBe(true);
    expect(hasCapability('AGENT', 'MARCHES_READ')).toBe(false);
    expect(hasCapability('DIRECTION', 'PORTFOLIO')).toBe(true);
    expect(hasCapability('MARCHES', 'PORTFOLIO')).toBe(false);
    expect(hasCapability('FINANCE', 'DECOMPTES_WRITE')).toBe(true);
    expect(hasCapability('FINANCE', 'MARCHES_WRITE')).toBe(false);
    expect(canDecide('FINANCE', 'PAIEMENT')).toBe(true);
    expect(canDecide('MARCHES', 'ATTRIBUTION')).toBe(false);
    expect(canDecide('ADMIN', 'ATTRIBUTION')).toBe(false);
  });

  it('scopes contracts by direction and assignment', () => {
    const s = new SecurityAgent({} as any);
    expect(s.marcheScope(user('ADMIN'))).toEqual({});
    expect(s.marcheScope(user('AGENT'))).toEqual({ id: -1 });
    expect(s.marcheScope(user('EXECUTION', 7, 'DT'))).toEqual({
      OR: [{ access: { some: { userId: 7 } } }, { direction: 'DT' }],
    });
  });

  it('refuses and journals access to a contract outside the scope', async () => {
    const db: any = {
      marche: {
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn().mockResolvedValue({ id: 3 }),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const s = new SecurityAgent(db);
    await expect(
      s.assertMarcheAccess(user('EXECUTION', 7, 'DT'), 3),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(db.auditLog.create.mock.calls[0][0].data).toMatchObject({
      outcome: 'DENIED',
      resourceId: '3',
    });
    db.marche.findUnique.mockResolvedValue(null);
    await expect(
      s.assertMarcheAccess(user('EXECUTION'), 4),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('never fails a request because journaling failed', async () => {
    const s = new SecurityAgent({
      auditLog: { create: jest.fn().mockRejectedValue(new Error('db')) },
    } as any);
    await expect(s.log(user('ADMIN'), 'X', 'ALLOWED')).resolves.toBeUndefined();
  });
});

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

function legal(
  results: any[] | Error,
  lexical: any[] = [],
  llm: any = 'Réponse [S1]',
) {
  const documents: any = {
    searchDocuments:
      results instanceof Error
        ? jest.fn().mockRejectedValue(results)
        : jest.fn().mockResolvedValue({ query: 'q', results }),
  };
  const db: any = { chunk: { findMany: jest.fn().mockResolvedValue(lexical) } };
  const ai: any = {
    generateAnswer:
      llm instanceof Error
        ? jest.fn().mockRejectedValue(llm)
        : jest.fn().mockResolvedValue(llm),
  };
  return { agent: new LegalRagAgent(documents, db, ai), ai, db };
}

describe('Legal RAG agent', () => {
  it('never calls the LLM when nothing relevant is retrieved (FR and AR)', async () => {
    const { agent, ai } = legal([]);
    const fr = await agent.answer(
      'Quel est le délai X ?',
      'fr',
      'fr',
      'GENERAL',
      [],
    );
    expect(fr.status).toBe('NO_SOURCE');
    expect(fr.answer).toContain('ne figure pas');
    const ar = await agent.answer(
      'ما هي آجال الصفقة؟',
      'ar',
      'ar',
      'GENERAL',
      [],
    );
    expect(ar.answer).toMatch(/[؀-ۿ]/);
    expect(ai.generateAnswer).not.toHaveBeenCalled();
  });

  it('passes labelled sources and the language to the LLM', async () => {
    const { agent, ai } = legal([chunk]);
    const r = await agent.answer(
      'Seuils travaux ?',
      'tn',
      'ar',
      'PASSATION',
      [],
    );
    const [, sources, , language] = ai.generateAnswer.mock.calls[0];
    expect(sources[0]).toMatchObject({
      key: 'S1',
      article: 'Art. 50',
      sourceTypeLabel: 'Texte réglementaire',
    });
    expect(language).toBe('tn');
    expect(r.sources[0].score).toBe(0.812);
  });

  it('puts the article cited in the question first (lexical retrieval)', async () => {
    const lex = {
      id: 9,
      article: 'Art. 104',
      content: 'Art. 104 - ... 90 jours',
      document: {
        id: 1,
        name: 'd',
        title: 'Décret',
        sourceType: 'REGLEMENTAIRE',
        legalStatus: 'MODIFIE',
        validated: false,
      },
    };
    const { agent } = legal([chunk], [lex]);
    const { chunks } = await agent.retrieve(
      'Que prévoit l’art. 104 ?',
      'EXECUTION',
    );
    expect(chunks[0].article).toBe('Art. 104');
    expect(agent.toSources(chunks)[0].retrieval).toBe('lexical');
  });

  it('drops repealed texts and warns about the same article in two texts', async () => {
    const { agent } = legal([
      { ...chunk, chunkId: 1, legalStatus: 'ABROGE' },
      { ...chunk, chunkId: 2, article: 'Art. 53', title: 'Décret 2014' },
      {
        ...chunk,
        chunkId: 3,
        article: 'Art. 53 (nouveau)',
        title: 'Décret 2018',
      },
    ]);
    const { chunks, warnings } = await agent.retrieve('publicité', 'PASSATION');
    expect(chunks.map((c) => c.chunkId)).toEqual([2, 3]);
    expect(warnings.join(' ')).toContain('abrogé');
    expect(warnings.join(' ')).toContain(
      'Art. 53 figure dans plusieurs textes',
    );
  });

  it('reports retrieval failure when nothing at all can be retrieved', async () => {
    const { agent } = legal(new Error('qdrant down'));
    await expect(
      agent.answer('question', 'fr', 'fr', 'GENERAL', []),
    ).rejects.toBeInstanceOf(RetrievalUnavailableError);
  });

  it('degrades to sourced passages when the LLM is unavailable', async () => {
    const { agent } = legal([chunk], [], new Error('402'));
    const r = await agent.answer('Seuils ?', 'fr', 'fr', 'GENERAL', []);
    expect(r.degraded).toBe(true);
    expect(r.answer).toContain('[S1]');
    expect(r.warnings.join(' ')).toContain('mode dégradé');
  });
});

describe('Document intelligence agent', () => {
  const agent = new DocumentIntelligenceAgent({} as any, new ChunkService());

  it('extracts dates, amounts, references, articles and clauses', () => {
    const r = agent.extract(
      'Marché n° 12/2026 notifié le 01/04/2026 pour un montant de 2 250 000 DT. Les pénalités de retard sont de 1/1000 par jour, conformément à l’art. 171. Le cautionnement définitif est fixé à 3 %.',
    );
    expect(r.dates).toContain('2026-04-01');
    expect(r.amounts).toContain(2250000);
    expect(r.references).toContain('12/2026');
    expect(r.articles).toContain('Art. 171');
    expect(r.clauses.map((c) => c.type)).toEqual(
      expect.arrayContaining(['PENALITES', 'GARANTIES']),
    );
  });

  it('compares two versions article by article', () => {
    const r = agent.compareTexts(
      'Art. 1 - Objet du texte initial.\nArt. 2 - Délai de trente jours pour la publication.\nArt. 3 - Disposition supprimée plus tard.',
      'Art. 1 - Objet du texte initial.\nArt. 2 - Délai de quinze jours pour la publication.\nArt. 4 - Disposition nouvelle ajoutée.',
    );
    expect(r.modified.map((m) => m.article)).toEqual(['Art. 2']);
    expect(r.added).toEqual(['Art. 4']);
    expect(r.removed).toEqual(['Art. 3']);
    expect(r.unchanged).toBe(1);
  });

  it('checks offer arithmetic without awarding or eliminating', () => {
    const r = agent.compareOffers(
      [
        {
          soumissionnaire: 'A',
          montantDeclare: 1000,
          lignes: [
            { quantite: 10, prixUnitaire: 90, totalDeclare: 900 },
            { quantite: 1, prixUnitaire: 120, totalDeclare: 100 },
          ],
        },
        { soumissionnaire: 'B', montantDeclare: 1050 },
      ],
      1100,
    );
    const a = r.offres.find((o) => o.soumissionnaire === 'A')!;
    expect(a.montantRecalcule).toBe(1020);
    expect(a.anomalies).toHaveLength(2);
    expect(r.offres[0].soumissionnaire).toBe('A');
    expect(r.warnings.join(' ')).toContain('aucune offre n’est éliminée');
  });

  it('rejects invalid offer input', () => {
    expect(() => agent.compareOffers([])).toThrow();
    expect(() =>
      agent.compareOffers([{ soumissionnaire: '', montantDeclare: 1 }]),
    ).toThrow();
  });
});

describe('Monitoring agent', () => {
  const html = (links: string[], text = 'Actualités') =>
    `<html><script>var t=${Date.now()}</script><body><h1>${text}</h1>${links.map((l) => `<a href="${l}">${l}</a>`).join('')}</body></html>`;

  it('fingerprints visible text only and resolves links', () => {
    const a = digestHtml(
      html(['/fr/a']),
      'https://www.marchespublics.gov.tn/fr/',
    );
    const b = digestHtml(
      html(['/fr/a']),
      'https://www.marchespublics.gov.tn/fr/',
    );
    expect(a.hash).toBe(b.hash); // scripts ignored
    expect(a.links[0].url).toBe('https://www.marchespublics.gov.tn/fr/a');
  });

  function monitoring(pages: { status: number; text: string }[] | Error) {
    const snapshots: any[] = [];
    const db: any = {
      watchSource: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 1, name: 'ONMP', url: 'https://x.tn/' }),
        update: jest.fn(),
        findMany: jest.fn().mockResolvedValue([{ id: 1 }]),
      },
      watchSnapshot: {
        findFirst: jest
          .fn()
          .mockImplementation(() =>
            Promise.resolve(
              [...snapshots].reverse().find((s) => s.status === 'OK') ?? null,
            ),
          ),
        create: jest.fn().mockImplementation(({ data }) => {
          snapshots.push(data);
          return Promise.resolve({ id: snapshots.length, ...data });
        }),
      },
      alert: { upsert: jest.fn() },
      auditLog: { create: jest.fn() },
    };
    const agent = new MonitoringAgent(db, new SecurityAgent(db), {
      get: () => undefined,
    } as any);
    let i = 0;
    agent.fetcher = async () => {
      if (pages instanceof Error) throw pages;
      return pages[i++];
    };
    return { agent, db };
  }

  it('first snapshot, then no change, then a new publication raises an alert', async () => {
    const { agent, db } = monitoring([
      { status: 200, text: html(['/a']) },
      { status: 200, text: html(['/a']) },
      { status: 200, text: html(['/a', '/nouveau-guide'], 'Nouveau guide') },
    ]);
    expect(await agent.checkSource(1)).toMatchObject({
      firstSnapshot: true,
      changed: false,
    });
    expect(await agent.checkSource(1)).toMatchObject({
      changed: false,
      newLinks: [],
    });
    const third: any = await agent.checkSource(1);
    expect(third.changed).toBe(true);
    expect(third.newLinks[0].url).toBe('https://x.tn/nouveau-guide');
    expect(db.alert.upsert).toHaveBeenCalledTimes(1);
    expect(db.alert.upsert.mock.calls[0][0].create.message).toContain(
      'valider',
    );
  });

  it('records fetch errors without raising an alert', async () => {
    const { agent, db } = monitoring(new Error('ENOTFOUND'));
    const r: any = await agent.checkSource(1);
    expect(r.status).toBe('ERROR');
    expect(db.alert.upsert).not.toHaveBeenCalled();
  });

  it('does not claim "no new publication" when every source failed', async () => {
    const { agent } = monitoring(
      Object.assign(new Error('fetch failed'), {
        cause: { code: 'CERT_HAS_EXPIRED' },
      }),
    );
    const r = await agent.checkAll(null);
    expect(r.summary).toContain('a échoué');
    expect((r.results[0] as any).error).toContain('CERT_HAS_EXPIRED');
  });

  it('reports "no new publication" when nothing changed', async () => {
    const { agent } = monitoring([{ status: 200, text: html([]) }]);
    expect((await agent.checkAll(null)).summary).toContain(
      'Aucune nouvelle publication',
    );
  });
});

describe('Analytics agent', () => {
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  const marche = (over: any = {}) => ({
    id: 1,
    reference: 'T-1',
    objet: 'Test',
    status: 'EN_EXECUTION',
    direction: null,
    isDemo: true,
    montantContrat: 1_000_000,
    dateNotification: d('2026-03-01'),
    datePrevueLancement: null,
    dateLancement: null,
    delaiExecution: 100,
    delaiUnite: 'CALENDAIRES',
    delaiSource: 'CCAP',
    avancementPhysique: 50,
    avancementPrevu: 90,
    ordres: [
      {
        numero: 'OS1',
        type: 'DEMARRAGE',
        date: d('2026-04-01'),
        jours: null,
        validated: true,
      },
    ],
    avenants: [],
    decomptes: [
      {
        numero: 'D1',
        type: 'PROVISOIRE',
        montant: 200_000,
        montantPaye: 200_000,
        status: 'PAYE',
        datePaiement: d('2026-06-15'),
        dateConstatation: d('2026-06-01'),
        dateMandatement: d('2026-06-10'),
      },
    ],
    garanties: [
      {
        type: 'DEFINITIVE',
        status: 'ACTIVE',
        dateEcheance: d('2026-11-01'),
        montant: 30_000,
      },
    ],
    receptions: [],
    ...over,
  });
  const setup = (marches: any[]) => {
    const db: any = {
      marche: { findMany: jest.fn().mockResolvedValue(marches) },
    };
    const rules: any = {
      options: jest
        .fn()
        .mockResolvedValue({ holidays: new Set(), validated: new Map() }),
    };
    return new AnalyticsAgent(db, new SecurityAgent(db), rules);
  };
  const now = d('2026-11-28');
  const admin = user('ADMIN');

  it('lists late contracts with their justification and the incomplete ones', async () => {
    const a = setup([
      marche(),
      marche({ id: 2, reference: 'T-2', delaiUnite: null }),
    ]);
    const r = await a.late(admin, now);
    expect(r.late).toHaveLength(1);
    expect(r.late[0]).toMatchObject({
      reference: 'T-1',
      endDate: '2026-07-10',
      delayDays: 141,
    });
    expect(r.late[0].steps.length).toBeGreaterThan(1);
    expect(r.incomplete[0].reference).toBe('T-2');
  });

  it('scores risks with explicit factors', async () => {
    const r = await setup([marche()]).risks(admin, now);
    const codes = r.risks[0].factors.map((f) => f.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'RETARD',
        'ECART_AVANCEMENT',
        'GARANTIE_EXPIREE',
      ]),
    );
    expect(r.risks[0].niveau).toBe('ELEVE');
  });

  it('computes engagements and declared payments from recorded data only', async () => {
    const r = await setup([
      marche(),
      marche({
        id: 3,
        reference: 'P',
        status: 'PROGRAMME',
        montantContrat: null,
      }),
    ]).finance(admin, 'quarter');
    expect(r.totalEngagements).toBe(1_000_000);
    expect(r.totalPaiements).toBe(200_000);
    expect(r.tauxPaiement).toBe(20);
    expect(r.periods).toEqual([
      { period: '2026-T1', engagements: 1_000_000, paiements: 0 },
      { period: '2026-T2', engagements: 0, paiements: 200_000 },
    ]);
  });

  it('returns empty indicators instead of inventing them', async () => {
    const r = await setup([]).dashboard(admin, now);
    expect(r.nombreMarches).toBe(0);
    expect(r.avancementMoyen).toBeNull();
    expect(r.tauxPaiement).toBeNull();
  });
});
