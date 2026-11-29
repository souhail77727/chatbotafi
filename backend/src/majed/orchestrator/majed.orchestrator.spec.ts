import {
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { MajedOrchestrator } from './majed.orchestrator';
import { SecurityAgent } from '../agents/security/security.agent';
import { RulesService } from '../agents/rules/rules.service';
import { AnalyticsAgent } from '../agents/analytics/analytics.agent';
import { AssistantSupport } from '../assistants/assistant-support';
import { PassationAssistant } from '../assistants/passation.assistant';
import { ExecutionAssistant } from '../assistants/execution.assistant';
import { DirectionAssistant } from '../assistants/direction.assistant';
import { RetrievalUnavailableError } from '../agents/legal/legal-rag.agent';
import { ValidationsService } from '../validations/validations.service';

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const NOW = d('2026-11-28');
const u = (role: any, id = 1) => ({
  id,
  email: `${role}@afi.test`,
  name: role,
  role,
  direction: null,
});

const demoMarche = {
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
  delaiSource: 'CCAP art. 8',
  penaliteTauxJournalier: 0.001,
  penaliteBase: 'MONTANT_CONTRAT',
  penalitePlafond: null,
  penaliteSource: 'CCAP art. 12',
  avancementPhysique: 55,
  avancementPrevu: 80,
  datePrevueLancement: null,
  dateLancement: null,
  dateNotification: d('2026-04-01'),
  ordres: [
    {
      numero: 'OS-1',
      type: 'DEMARRAGE',
      date: d('2026-04-15'),
      jours: null,
      validated: true,
    },
    {
      numero: 'OS-2',
      type: 'ARRET',
      date: d('2026-06-01'),
      jours: null,
      validated: true,
    },
    {
      numero: 'OS-3',
      type: 'REPRISE',
      date: d('2026-06-21'),
      jours: null,
      validated: true,
    },
  ],
  avenants: [],
  decomptes: [],
  garanties: [],
  receptions: [],
};

function setup(
  opts: { marches?: any[]; retrieval?: any[] | Error; llm?: string } = {},
) {
  const marches = opts.marches ?? [];
  const db: any = {
    marche: {
      findMany: jest.fn().mockImplementation(({ where }) => {
        const scope = where?.AND?.[0] ?? where;
        if (scope?.id === -1) return Promise.resolve([]);
        const id = where?.AND?.[1]?.id;
        return Promise.resolve(
          id ? marches.filter((m) => m.id === id) : marches,
        );
      }),
      findFirst: jest
        .fn()
        .mockImplementation(({ where }) =>
          Promise.resolve(
            where.AND[1]?.id === -1
              ? null
              : (marches.find((m) => m.id === where.AND[0].id) ?? null),
          ),
        ),
      findUnique: jest
        .fn()
        .mockImplementation(({ where }) =>
          Promise.resolve(marches.find((m) => m.id === where.id) ?? null),
        ),
    },
    publicHoliday: { findMany: jest.fn().mockResolvedValue([]) },
    ruleValidation: { findMany: jest.fn().mockResolvedValue([]) },
    chunk: { findMany: jest.fn().mockResolvedValue([]) },
    agentRun: { create: jest.fn().mockResolvedValue({ id: 77 }) },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
  };
  const chat: any = {
    getOwnedChat: jest.fn().mockResolvedValue({ id: 10, userId: 1 }),
    recentTurns: jest.fn().mockResolvedValue([]),
    saveTurn: jest.fn().mockResolvedValue({ chatId: 10, conversationId: 99 }),
  };
  const legal: any = {
    answer: jest.fn().mockImplementation(async () => {
      if (opts.retrieval instanceof Error) throw opts.retrieval;
      const sources = (opts.retrieval ?? []).map((s: any, i: number) => ({
        ...s,
        key: `S${i + 1}`,
      }));
      return sources.length
        ? {
            status: 'OK',
            answer: opts.llm ?? 'Réponse [S1]',
            sources,
            warnings: [],
            degraded: false,
          }
        : {
            status: 'NO_SOURCE',
            answer: 'Cette information ne figure pas…',
            sources: [],
            warnings: [],
            degraded: false,
          };
    }),
    passagesForArticle: jest.fn().mockResolvedValue([]),
    toSources: jest.fn().mockReturnValue([]),
  };
  const security = new SecurityAgent(db);
  const rules = new RulesService(db);
  const analytics = new AnalyticsAgent(db, security, rules);
  const support = new AssistantSupport(legal);
  const marchesService: any = {
    findInText: jest
      .fn()
      .mockImplementation(async (user: any, text: string) =>
        security.can(user, 'MARCHES_READ')
          ? (marches.find((m) => text.includes(m.reference)) ?? null)
          : null,
      ),
  };
  const orchestrator = new MajedOrchestrator(
    db,
    chat,
    security,
    marchesService,
    new PassationAssistant(support, rules),
    new ExecutionAssistant(support, rules, analytics, security),
    new DirectionAssistant(support, analytics, security),
    support,
  );
  return { orchestrator, db, chat, legal };
}

describe('Majed orchestrator', () => {
  it('validates the question', async () => {
    const { orchestrator } = setup();
    await expect(
      orchestrator.ask(u('AGENT'), { message: '  ' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      orchestrator.ask(u('AGENT'), { message: 'x'.repeat(4001) }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("refuses another user's chat", async () => {
    const { orchestrator, chat } = setup();
    chat.getOwnedChat.mockRejectedValue(new ForbiddenException());
    await expect(
      orchestrator.ask(u('AGENT'), { message: 'question', chatId: 10 }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('routes a threshold question to Passation and the rules engine (no LLM)', async () => {
    const { orchestrator, legal } = setup();
    const r = await orchestrator.ask(
      u('AGENT'),
      {
        message:
          'Travaux estimés à 350 000 DT TTC : procédure simplifiée possible ?',
      },
      NOW,
    );
    expect(r.majed.assistant).toBe('Assistant Passation');
    expect(r.majed.calculations[0]).toMatchObject({
      ruleCode: 'SEUILS_ART_50',
      result: { value: 'ELIGIBLE' },
    });
    expect(r.majed.agents).toEqual(
      expect.arrayContaining(['Orchestrator', 'RulesEngine']),
    );
    expect(legal.answer).not.toHaveBeenCalled();
  });

  it('asks for the missing nature instead of guessing', async () => {
    const { orchestrator } = setup();
    const r = await orchestrator.ask(
      u('AGENT'),
      { message: 'Procédure simplifiée pour 350 000 DT ?' },
      NOW,
    );
    expect(r.majed.status).toBe('NEED_INFO');
    expect(r.majed.missing[0]).toContain('Nature');
  });

  it('routes legal questions to the Legal RAG agent and keeps the /chat contract', async () => {
    const { orchestrator, chat } = setup({
      retrieval: [{ chunkId: 1, article: 'Art. 51' }],
    });
    const r = await orchestrator.ask(
      u('AGENT'),
      { message: 'Quel est le rôle de la commission d’achats ?' },
      NOW,
    );
    expect(r).toMatchObject({
      answer: 'Réponse [S1]',
      chatId: 10,
      conversationId: 99,
      noSource: false,
    });
    expect(r.majed.intent).toBe('LEGAL_QA');
    expect(chat.saveTurn.mock.calls[0][3]).toMatchObject({
      assistant: 'Assistant Passation',
      intent: 'LEGAL_QA',
      agentRunId: 77,
    });
  });

  it('flags turns without sources', async () => {
    const { orchestrator, chat } = setup({ retrieval: [] });
    const r = await orchestrator.ask(
      u('AGENT'),
      { message: 'Quel est le délai X du texte Y ?' },
      NOW,
    );
    expect(r.noSource).toBe(true);
    expect(chat.saveTurn.mock.calls[0][3].noSource).toBe(true);
  });

  it('returns 503 without saving when retrieval is down', async () => {
    const { orchestrator, chat } = setup({
      retrieval: new RetrievalUnavailableError('down'),
    });
    await expect(
      orchestrator.ask(
        u('AGENT'),
        { message: 'Quel est le délai du texte ?' },
        NOW,
      ),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(chat.saveTurn).not.toHaveBeenCalled();
  });

  it('blocks reserved actions, journals them and requires human validation', async () => {
    const { orchestrator, db } = setup();
    const r = await orchestrator.ask(
      u('DIRECTION'),
      { message: 'Attribue le marché à la société X' },
      NOW,
    );
    expect(r.majed.status).toBe('BLOCKED_ACTION');
    expect(r.majed.humanValidation).toMatchObject({
      required: true,
      type: 'ATTRIBUTION',
    });
    expect(db.auditLog.create.mock.calls[0][0].data).toMatchObject({
      action: 'RESERVED_ACTION_BLOCKED',
      outcome: 'DENIED',
    });
  });

  it('answers a blocked action in Arabic when asked in Arabic', async () => {
    const { orchestrator } = setup();
    const r = await orchestrator.ask(
      u('AGENT'),
      { message: 'اسند الصفقة للشركة' },
      NOW,
    );
    expect(r.answer).toMatch(/[؀-ۿ]/);
  });

  it('refuses the portfolio to a role without the capability', async () => {
    const { orchestrator, db } = setup({ marches: [demoMarche] });
    const r = await orchestrator.ask(
      u('MARCHES'),
      { message: 'Quels sont les marchés actuellement en retard ?' },
      NOW,
    );
    expect(r.majed.status).toBe('FORBIDDEN');
    expect(db.auditLog.create).toHaveBeenCalled();
  });

  it('lists late contracts for the Direction Générale, from the data', async () => {
    const { orchestrator } = setup({ marches: [demoMarche] });
    const r = await orchestrator.ask(
      u('DIRECTION'),
      { message: 'Quels sont les marchés actuellement en retard ?' },
      NOW,
    );
    expect(r.majed.assistant).toBe('Assistant Direction Générale');
    expect(r.answer).toContain('DEMO-AO-01/2026');
    expect(r.majed.warnings.join(' ')).toContain('démonstration');
    expect((r.majed.data as any).late[0].delayDays).toBe(27);
  });

  it('says there is no data instead of inventing indicators', async () => {
    const { orchestrator } = setup({ marches: [] });
    const r = await orchestrator.ask(
      u('DIRECTION'),
      { message: 'Prépare une synthèse de la situation des marchés' },
      NOW,
    );
    expect(r.majed.status).toBe('NO_SOURCE');
  });

  it('runs the penalty workflow: contract data, rules engine, legal basis, human validation', async () => {
    const { orchestrator, legal } = setup({ marches: [demoMarche] });
    const r = await orchestrator.ask(
      u('ADMIN'),
      { message: 'Calcule les pénalités de retard du marché DEMO-AO-01/2026' },
      NOW,
    );
    expect(r.majed.assistant).toBe("Assistant Suivi d'exécution");
    expect(r.majed.marcheId).toBe(1);
    const codes = r.majed.calculations.map((c: any) => c.ruleCode);
    expect(codes).toEqual(['FIN_EXECUTION_CONTRACTUELLE', 'PENALITE_RETARD']);
    expect(r.majed.calculations[1].result.amount).toBe(60_750);
    expect(r.majed.humanValidation?.required).toBe(true);
    expect(legal.passagesForArticle).toHaveBeenCalledWith('Art. 171', 2);
  });

  it('asks for the contract when none is given for a penalty', async () => {
    const { orchestrator } = setup({
      marches: [demoMarche],
      retrieval: [{ chunkId: 1, article: 'Art. 171' }],
    });
    const r = await orchestrator.ask(
      u('EXECUTION'),
      { message: 'Comment calculer les pénalités de retard ?' },
      NOW,
    );
    expect(r.majed.warnings.join(' ')).toContain('référence du marché');
  });

  it('computes a payment deadline from a date in the question', async () => {
    const { orchestrator } = setup();
    const r = await orchestrator.ask(
      u('AGENT'),
      { message: 'Décompte constaté le 02/11/2026 : délai de mandatement ?' },
      NOW,
    );
    expect(r.majed.calculations[0]).toMatchObject({
      ruleCode: 'MANDATEMENT',
      result: { date: '2026-12-02' },
    });
  });

  it('reports a blocked rule rather than computing it', async () => {
    const { orchestrator } = setup();
    const r = await orchestrator.ask(
      u('AGENT'),
      {
        message:
          'Procédure simplifiée : ouverture le 15/12/2026, quand convoquer les membres de la commission d’achats ?',
      },
      NOW,
    );
    expect(r.majed.calculations[0].validation.status).toBe('BLOQUE');
    expect(r.majed.status).toBe('NO_SOURCE');
  });

  it('tells the user when the selected assistant was not the right one', async () => {
    const { orchestrator } = setup({ marches: [demoMarche] });
    const r = await orchestrator.ask(
      u('DIRECTION'),
      {
        message: 'Quels sont les marchés actuellement en retard ?',
        assistant: 'PASSATION',
      },
      NOW,
    );
    expect(r.majed.routing.overriddenHint).toBe('PASSATION');
    expect(r.answer).toContain('Assistant Direction Générale');
  });

  it('records a full trace of the agents called', async () => {
    const { orchestrator, db } = setup();
    await orchestrator.ask(
      u('AGENT'),
      { message: 'Travaux estimés à 350 000 DT TTC : procédure simplifiée ?' },
      NOW,
    );
    const run = db.agentRun.create.mock.calls[0][0].data;
    expect(run).toMatchObject({
      intent: 'THRESHOLD_CHECK',
      domain: 'PASSATION',
      status: 'OK',
    });
    expect(run.trace.steps.map((s: any) => s.agent)).toEqual(
      expect.arrayContaining(['Orchestrator', 'RulesEngine']),
    );
  });
});

describe('Human validation', () => {
  const db: any = {
    validationRequest: {
      create: jest
        .fn()
        .mockImplementation(({ data }) => Promise.resolve({ id: 5, ...data })),
      findUnique: jest.fn(),
      update: jest
        .fn()
        .mockImplementation(({ data }) => Promise.resolve({ id: 5, ...data })),
    },
    auditLog: { create: jest.fn() },
  };
  const service = new ValidationsService(db, new SecurityAgent(db));

  it('marks every prepared draft as a project to validate', async () => {
    const r = await service.create(u('MARCHES', 2), {
      type: 'ATTRIBUTION',
      title: 'Projet de PV',
      draft: 'texte',
    });
    expect(r.draft).toContain('PROJET À VALIDER');
    expect(r.status ?? 'PENDING').toBe('PENDING');
  });

  it('only an authorised role, other than the author, may decide', async () => {
    db.validationRequest.findUnique.mockResolvedValue({
      id: 5,
      type: 'ATTRIBUTION',
      status: 'PENDING',
      requestedById: 2,
    });
    await expect(
      service.decide(u('MARCHES', 3), 5, { decision: 'APPROVED' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.decide(u('ADMIN', 4), 5, { decision: 'APPROVED' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    db.validationRequest.findUnique.mockResolvedValue({
      id: 5,
      type: 'ATTRIBUTION',
      status: 'PENDING',
      requestedById: 9,
    });
    await expect(
      service.decide(u('DIRECTION', 9), 5, { decision: 'APPROVED' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    const ok = await service.decide(u('DIRECTION', 8), 5, {
      decision: 'APPROVED',
    });
    expect(ok).toMatchObject({ status: 'APPROVED', decidedById: 8 });
  });

  it('refuses a request from a role that cannot request', async () => {
    await expect(
      service.create(u('AGENT'), { type: 'PAIEMENT', title: 'x' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
