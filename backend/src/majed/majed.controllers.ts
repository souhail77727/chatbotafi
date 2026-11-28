import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Patch,
  Query,
} from '@nestjs/common';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.decorators';
import { DatabaseService } from '../database/database.service';
import { MajedOrchestrator } from './orchestrator/majed.orchestrator';
import type { AskInput } from './orchestrator/majed.orchestrator';
import { SecurityAgent } from './agents/security/security.agent';
import { RulesService } from './agents/rules/rules.service';
import { AnalyticsAgent } from './agents/analytics/analytics.agent';
import { AlertsService } from './agents/analytics/alerts.service';
import { MonitoringAgent } from './agents/monitoring/monitoring.agent';
import { DocumentIntelligenceAgent } from './agents/documents/document-intelligence.agent';
import { MarchesService } from './marches/marches.service';
import { ValidationsService } from './validations/validations.service';
import { ROLE_CAPABILITIES } from './agents/security/permissions';
import { MAJED_CATALOG } from './majed.catalog';

function parseDate(v: unknown, label: string): Date {
  const d = new Date(String(v ?? ''));
  if (!v || Number.isNaN(d.getTime()))
    throw new BadRequestException(`${label} invalide.`);
  return d;
}

@Controller('majed')
export class MajedController {
  constructor(
    private readonly orchestrator: MajedOrchestrator,
    private readonly db: DatabaseService,
    private readonly documents: DocumentIntelligenceAgent,
    private readonly security: SecurityAgent,
  ) {}

  @Post('ask')
  ask(@CurrentUser() user: AuthUser, @Body() body: AskInput) {
    return this.orchestrator.ask(user, body ?? {});
  }

  @Get('assistants')
  assistants(@CurrentUser() user: AuthUser) {
    return { ...MAJED_CATALOG, capabilities: ROLE_CAPABILITIES[user.role] };
  }

  @Roles('ADMIN')
  @Get('runs')
  runs(@Query('take') take?: string) {
    return this.db.agentRun.findMany({
      orderBy: { createdAt: 'desc' },
      take: Math.min(Number(take) || 100, 500),
      include: { user: { select: { id: true, name: true } } },
    });
  }

  @Post('tools/offers/compare')
  compareOffers(@Body() body: { offres?: any[]; estimation?: number }) {
    return this.documents.compareOffers(
      body?.offres ?? [],
      body?.estimation ?? null,
    );
  }

  @Post('documents/:id/extract')
  extract(@Param('id', ParseIntPipe) id: number) {
    return this.documents.extractFromDocument(id);
  }

  @Post('documents/extract-text')
  extractText(@Body() body: { text?: string }) {
    if (!body?.text?.trim()) throw new BadRequestException('Texte requis.');
    return this.documents.extract(body.text.slice(0, 500_000));
  }

  @Post('documents/compare')
  compare(@Body() body: { beforeId?: number; afterId?: number }) {
    if (!body?.beforeId || !body?.afterId)
      throw new BadRequestException('Deux documents requis.');
    return this.documents.compareDocuments(
      Number(body.beforeId),
      Number(body.afterId),
    );
  }
}

@Controller('rules')
export class RulesController {
  constructor(private readonly rules: RulesService) {}

  @Get()
  list() {
    return this.rules.listRules();
  }

  @Post('compute')
  compute(
    @Body()
    body: {
      ruleCode?: string;
      trigger?: string;
      variant?: string;
      nature?: string;
      secteurTic?: boolean;
      montantTTC?: number;
    },
  ) {
    if (body?.ruleCode === 'SEUILS_ART_50') {
      const nature = String(body.nature || '').toUpperCase();
      if (!['TRAVAUX', 'FOURNITURES', 'SERVICES', 'ETUDES'].includes(nature)) {
        throw new BadRequestException('Nature invalide.');
      }
      const amount = Number(body.montantTTC);
      if (!Number.isFinite(amount) || amount <= 0)
        throw new BadRequestException('Montant invalide.');
      return this.rules.article50(nature as any, !!body.secteurTic, amount);
    }
    if (!body?.ruleCode) throw new BadRequestException('Règle requise.');
    return this.rules.deadline(
      body.ruleCode,
      parseDate(body.trigger, 'Date du fait générateur'),
      body.variant,
    );
  }

  @Roles('ADMIN')
  @Post(':code/validate')
  validate(
    @CurrentUser() user: AuthUser,
    @Param('code') code: string,
    @Body() body: { version?: string; comment?: string; revoke?: boolean },
  ) {
    if (!body?.version) throw new BadRequestException('Version requise.');
    return body.revoke
      ? this.rules.revokeRule(code, body.version)
      : this.rules.validateRule(code, body.version, user, body.comment);
  }

  @Get('holidays')
  holidays() {
    return this.rules.listHolidays();
  }

  @Roles('ADMIN')
  @Post('holidays')
  addHoliday(@Body() body: { date?: string; label?: string }) {
    return this.rules.addHoliday(
      parseDate(body?.date, 'Date'),
      String(body?.label ?? ''),
    );
  }

  @Roles('ADMIN')
  @Delete('holidays/:id')
  removeHoliday(@Param('id', ParseIntPipe) id: number) {
    return this.rules.removeHoliday(id);
  }
}

@Controller('analytics')
export class AnalyticsController {
  constructor(
    private readonly analytics: AnalyticsAgent,
    private readonly security: SecurityAgent,
  ) {}

  private async guard(user: AuthUser, what: string) {
    await this.security.require(user, 'PORTFOLIO', 'Analytics', what);
  }

  @Get('dashboard')
  async dashboard(@CurrentUser() user: AuthUser) {
    await this.guard(user, 'dashboard');
    return this.analytics.dashboard(user, new Date());
  }

  @Get('late')
  async late(@CurrentUser() user: AuthUser) {
    await this.guard(user, 'late');
    return this.analytics.late(user, new Date());
  }

  @Get('risks')
  async risks(@CurrentUser() user: AuthUser) {
    await this.guard(user, 'risks');
    return this.analytics.risks(user, new Date());
  }

  @Get('finance')
  async finance(
    @CurrentUser() user: AuthUser,
    @Query('groupBy') groupBy?: string,
  ) {
    await this.guard(user, 'finance');
    const g = ['month', 'quarter', 'year'].includes(String(groupBy))
      ? (groupBy as any)
      : 'quarter';
    return this.analytics.finance(user, g);
  }

  @Get('deadlines')
  async deadlines(@CurrentUser() user: AuthUser, @Query('days') days?: string) {
    await this.security.require(user, 'ALERTS_READ', 'Analytics', 'deadlines');
    return this.analytics.deadlines(
      user,
      new Date(),
      Math.min(Number(days) || 60, 365),
    );
  }
}

@Controller('alerts')
export class AlertsController {
  constructor(
    private readonly alerts: AlertsService,
    private readonly security: SecurityAgent,
  ) {}

  @Get()
  async list(@CurrentUser() user: AuthUser, @Query('status') status?: string) {
    await this.security.require(user, 'ALERTS_READ', 'Alert');
    return this.alerts.list(user, status);
  }

  @Post('refresh')
  async refresh(@CurrentUser() user: AuthUser) {
    await this.security.require(user, 'MARCHES_READ_ALL', 'Alert');
    return this.alerts.refresh(user);
  }

  @Post(':id/ack')
  ack(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.alerts.acknowledge(user, id);
  }
}

@Roles('ADMIN')
@Controller('monitoring')
export class MonitoringController {
  constructor(private readonly monitoring: MonitoringAgent) {}

  @Get('sources')
  sources() {
    return this.monitoring.listSources();
  }

  @Post('sources/defaults')
  defaults(@CurrentUser() user: AuthUser) {
    return this.monitoring.addDefaultSources(user);
  }

  @Post('sources')
  add(
    @CurrentUser() user: AuthUser,
    @Body() body: { name?: string; url?: string; category?: string },
  ) {
    return this.monitoring.addSource(user, body ?? {});
  }

  @Post('check')
  check(@CurrentUser() user: AuthUser) {
    return this.monitoring.checkAll(user);
  }

  @Get('snapshots')
  snapshots(@Query('sourceId') sourceId?: string) {
    return this.monitoring.snapshots(sourceId ? Number(sourceId) : undefined);
  }
}

@Controller('marches')
export class MarchesController {
  constructor(private readonly marches: MarchesService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
    @Query('q') q?: string,
  ) {
    return this.marches.list(user, { status, q });
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return this.marches.create(user, body ?? {});
  }

  @Roles('ADMIN')
  @Post('import')
  import(
    @CurrentUser() user: AuthUser,
    @Body() body: { marches?: Record<string, unknown>[] },
  ) {
    return this.marches.import(user, body?.marches ?? []);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.marches.get(user, id);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: Record<string, unknown>,
  ) {
    return this.marches.update(user, id, body ?? {});
  }

  @Post(':id/access')
  grant(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { userId?: number },
  ) {
    if (!body?.userId) throw new BadRequestException('Utilisateur requis.');
    return this.marches.grantAccess(user, id, Number(body.userId));
  }

  @Post('ordres-service/:osId/validate')
  validateOs(
    @CurrentUser() user: AuthUser,
    @Param('osId', ParseIntPipe) osId: number,
  ) {
    return this.marches.validateOrdre(user, osId);
  }

  @Post(':id/:kind')
  addChild(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Param('kind') kind: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.marches.addChild(user, id, kind, body ?? {});
  }
}

@Controller('validations')
export class ValidationsController {
  constructor(private readonly validations: ValidationsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('status') status?: string) {
    return this.validations.list(user, status);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: any) {
    return this.validations.create(user, body ?? {});
  }

  @Post(':id/decide')
  decide(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: any,
  ) {
    return this.validations.decide(user, id, body ?? {});
  }
}

@Roles('ADMIN')
@Controller('audit')
export class AuditController {
  constructor(private readonly security: SecurityAgent) {}

  @Get('logs')
  logs(
    @Query('take') take?: string,
    @Query('outcome') outcome?: string,
    @Query('action') action?: string,
  ) {
    return this.security.listLogs({
      take: take ? Number(take) : undefined,
      outcome,
      action,
    });
  }
}
