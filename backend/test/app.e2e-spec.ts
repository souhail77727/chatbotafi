import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { DatabaseService } from '../src/database/database.service';
import { DocumentsService } from '../src/documents/documents.service';
import { AiService } from '../src/ai/ai.service';
import { EmbeddingService } from '../src/embedding/embedding.service';
import { VectorService } from '../src/vector/vector.service';
import { hashPassword } from '../src/auth/password';

/**
 * HTTP integration test of Majed: the real Nest application (guards,
 * controllers, orchestrator, assistants, agents) with an in-memory database
 * and stubbed external services (Qdrant, Gemini, OpenRouter).
 */

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const password = hashPassword('motdepasse-test');
const users = [
  {
    id: 1,
    email: 'admin@afi.test',
    name: 'Admin',
    role: 'ADMIN',
    direction: null,
    active: true,
    passwordHash: password,
  },
  {
    id: 2,
    email: 'agent@afi.test',
    name: 'Agent',
    role: 'AGENT',
    direction: null,
    active: true,
    passwordHash: password,
  },
  {
    id: 3,
    email: 'dg@afi.test',
    name: 'DG',
    role: 'DIRECTION',
    direction: null,
    active: true,
    passwordHash: password,
  },
  {
    id: 4,
    email: 'exec@afi.test',
    name: 'Exec',
    role: 'EXECUTION',
    direction: 'AUTRE',
    active: true,
    passwordHash: password,
  },
];
const marche = {
  id: 1,
  reference: 'DEMO-AO-01/2026',
  objet: 'Travaux fictifs',
  nature: 'TRAVAUX',
  status: 'EN_EXECUTION',
  direction: 'DEMO',
  isDemo: true,
  montantContrat: 2_250_000,
  delaiExecution: 180,
  delaiUnite: 'CALENDAIRES',
  delaiSource: 'CCAP',
  penaliteTauxJournalier: 0.001,
  penaliteBase: null,
  penalitePlafond: null,
  penaliteSource: 'CCAP art. 12',
  avancementPhysique: null,
  avancementPrevu: null,
  dateNotification: d('2026-04-01'),
  datePrevueLancement: null,
  dateLancement: null,
  ordres: [
    {
      numero: 'OS-1',
      type: 'DEMARRAGE',
      date: d('2026-04-15'),
      jours: null,
      validated: true,
    },
  ],
  avenants: [],
  decomptes: [],
  garanties: [],
  receptions: [],
};

function inScope(where: any): boolean {
  if (!where) return true;
  if (where.AND) return where.AND.every(inScope);
  if (where.id === -1) return false;
  if (where.id !== undefined && where.id !== marche.id) return false;
  if (where.OR)
    return where.OR.some((w: any) =>
      w.direction ? w.direction === marche.direction : false,
    );
  return true;
}

const db: any = {
  $connect: jest.fn(),
  $queryRaw: jest.fn().mockResolvedValue([1]),
  user: {
    findUnique: jest.fn(({ where }) =>
      Promise.resolve(
        users.find((u) => u.id === where.id || u.email === where.email) ?? null,
      ),
    ),
  },
  chat: {
    create: jest.fn().mockResolvedValue({ id: 10, userId: 2 }),
    findUnique: jest.fn().mockResolvedValue(null),
  },
  conversation: {
    create: jest.fn(({ data }) => Promise.resolve({ id: 99, ...data })),
    findMany: jest.fn().mockResolvedValue([]),
  },
  marche: {
    findMany: jest.fn(({ where }) =>
      Promise.resolve(inScope(where) ? [marche] : []),
    ),
    findFirst: jest.fn(({ where }) =>
      Promise.resolve(inScope(where) ? marche : null),
    ),
    findUnique: jest.fn(({ where }) =>
      Promise.resolve(where.id === 1 ? marche : null),
    ),
  },
  publicHoliday: { findMany: jest.fn().mockResolvedValue([]) },
  ruleValidation: { findMany: jest.fn().mockResolvedValue([]) },
  chunk: { findMany: jest.fn().mockResolvedValue([]) },
  agentRun: { create: jest.fn().mockResolvedValue({ id: 1 }) },
  auditLog: { create: jest.fn().mockResolvedValue({}) },
  watchSource: { findMany: jest.fn().mockResolvedValue([]) },
};

describe('Majed HTTP API (integration)', () => {
  let app: INestApplication;
  const tokens: Record<string, string> = {};

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DatabaseService)
      .useValue(db)
      .overrideProvider(DocumentsService)
      .useValue({
        searchDocuments: jest
          .fn()
          .mockResolvedValue({ query: 'q', results: [] }),
      })
      .overrideProvider(AiService)
      .useValue({ generateAnswer: jest.fn().mockResolvedValue('Réponse [S1]') })
      .overrideProvider(EmbeddingService)
      .useValue({})
      .overrideProvider(VectorService)
      .useValue({
        health: async () => ({ ok: true, collection: 'test', points: 0 }),
      })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    for (const u of users) {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: u.email, password: 'motdepasse-test' });
      tokens[u.role] = res.body.token;
    }
  });

  afterAll(async () => {
    await app.close();
  });

  const ask = (role: string, message: string, extra: object = {}) =>
    request(app.getHttpServer())
      .post('/majed/ask')
      .set('Authorization', `Bearer ${tokens[role]}`)
      .send({ message, ...extra });

  it('GET /health is public', async () => {
    await request(app.getHttpServer()).get('/health').expect(200);
  });

  it('rejects unauthenticated calls to Majed', async () => {
    await request(app.getHttpServer())
      .post('/majed/ask')
      .send({ message: 'x' })
      .expect(401);
  });

  it('POST /chat keeps its contract and goes through the orchestrator', async () => {
    const res = await request(app.getHttpServer())
      .post('/chat')
      .set('Authorization', `Bearer ${tokens.AGENT}`)
      .send({
        message: 'Travaux estimés à 350 000 DT TTC : procédure simplifiée ?',
      })
      .expect(201);
    expect(res.body).toMatchObject({
      chatId: 10,
      conversationId: 99,
      noSource: false,
    });
    expect(res.body.majed.intent).toBe('THRESHOLD_CHECK');
  });

  it('routes a portfolio question and enforces the DG capability', async () => {
    const dg = await ask(
      'DIRECTION',
      'Quels sont les marchés actuellement en retard ?',
    ).expect(201);
    expect(dg.body.majed.assistant).toBe('Assistant Direction Générale');
    expect(dg.body.answer).toContain('DEMO-AO-01/2026');
    const agent = await ask(
      'AGENT',
      'Quels sont les marchés actuellement en retard ?',
    ).expect(201);
    expect(agent.body.majed.status).toBe('FORBIDDEN');
  });

  it('refuses a contract outside the user scope (backend check)', async () => {
    const res = await ask('EXECUTION', 'Calcule les pénalités', {
      marcheId: 1,
    }).expect(201);
    expect(res.body.majed.status).toBe('FORBIDDEN');
    await request(app.getHttpServer())
      .get('/marches/1')
      .set('Authorization', `Bearer ${tokens.EXECUTION}`)
      .expect(403);
  });

  it('blocks reserved actions', async () => {
    const res = await ask(
      'DIRECTION',
      'Signe le contrat du marché DEMO-AO-01/2026',
    ).expect(201);
    expect(res.body.majed.status).toBe('BLOCKED_ACTION');
  });

  it('protects the analytics, monitoring and audit endpoints by role', async () => {
    const server = app.getHttpServer();
    await request(server)
      .get('/analytics/dashboard')
      .set('Authorization', `Bearer ${tokens.AGENT}`)
      .expect(403);
    await request(server)
      .get('/analytics/dashboard')
      .set('Authorization', `Bearer ${tokens.DIRECTION}`)
      .expect(200);
    await request(server)
      .get('/monitoring/sources')
      .set('Authorization', `Bearer ${tokens.DIRECTION}`)
      .expect(403);
    await request(server)
      .get('/audit/logs')
      .set('Authorization', `Bearer ${tokens.AGENT}`)
      .expect(403);
  });

  it('computes a rule through the rules API', async () => {
    const res = await request(app.getHttpServer())
      .post('/rules/compute')
      .set('Authorization', `Bearer ${tokens.AGENT}`)
      .send({
        ruleCode: 'REGLEMENT_DEFINITIF_SOUMISSION',
        trigger: '2026-09-10',
      })
      .expect(201);
    expect(res.body.result.date).toBe('2026-12-09');
  });
});
