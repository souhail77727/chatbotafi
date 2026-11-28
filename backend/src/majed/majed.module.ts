import { Module, forwardRef } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { DocumentsModule } from '../documents/documents.module';
import { AiModule } from '../ai/ai.module';
import { ChatModule } from '../chat/chat.module';
import { ChunkService } from '../documents/chunk/chunk.service';
import { MajedOrchestrator } from './orchestrator/majed.orchestrator';
import { SecurityAgent } from './agents/security/security.agent';
import { RulesService } from './agents/rules/rules.service';
import { LegalRagAgent } from './agents/legal/legal-rag.agent';
import { DocumentIntelligenceAgent } from './agents/documents/document-intelligence.agent';
import { AnalyticsAgent } from './agents/analytics/analytics.agent';
import { AlertsService } from './agents/analytics/alerts.service';
import { MonitoringAgent } from './agents/monitoring/monitoring.agent';
import { MarchesService } from './marches/marches.service';
import { ValidationsService } from './validations/validations.service';
import { AssistantSupport } from './assistants/assistant-support';
import { PassationAssistant } from './assistants/passation.assistant';
import { ExecutionAssistant } from './assistants/execution.assistant';
import { DirectionAssistant } from './assistants/direction.assistant';
import {
  AlertsController,
  AnalyticsController,
  AuditController,
  MajedController,
  MarchesController,
  MonitoringController,
  RulesController,
  ValidationsController,
} from './majed.controllers';

@Module({
  imports: [
    DatabaseModule,
    DocumentsModule,
    AiModule,
    forwardRef(() => ChatModule),
  ],
  controllers: [
    MajedController,
    RulesController,
    AnalyticsController,
    AlertsController,
    MonitoringController,
    MarchesController,
    ValidationsController,
    AuditController,
  ],
  providers: [
    MajedOrchestrator,
    SecurityAgent,
    RulesService,
    LegalRagAgent,
    ChunkService,
    DocumentIntelligenceAgent,
    AnalyticsAgent,
    AlertsService,
    MonitoringAgent,
    MarchesService,
    ValidationsService,
    AssistantSupport,
    PassationAssistant,
    ExecutionAssistant,
    DirectionAssistant,
  ],
  exports: [MajedOrchestrator, SecurityAgent],
})
export class MajedModule {}
