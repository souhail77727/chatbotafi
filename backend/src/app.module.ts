import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { AppController } from './app.controller';
import { AppService } from './app.service';

import { ChatModule } from './chat/chat.module';
import { AiModule } from './ai/ai.module';
import { DocumentsModule } from './documents/documents.module';
import { DatabaseModule } from './database/database.module';
import { VectorModule } from './vector/vector.module';
import { EmbeddingModule } from './embedding/embedding.module';
import { AuthModule } from './auth/auth.module';
import { ToolsModule } from './tools/tools.module';
import { MajedModule } from './majed/majed.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // .env.local (machine-specific overrides) takes precedence over .env
      envFilePath: ['.env.local', '.env'],
    }),
    DatabaseModule,
    AuthModule,
    ChatModule,
    AiModule,
    DocumentsModule,
    VectorModule,
    EmbeddingModule,
    ToolsModule,
    MajedModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
