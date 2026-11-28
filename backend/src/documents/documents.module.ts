import { Module } from '@nestjs/common';

import { DocumentsController } from './documents.controller';
import { DocumentsService } from './documents.service';

import { MulterModule } from '@nestjs/platform-express';

import { ChunkService } from './chunk/chunk.service';

import { DatabaseModule } from '../database/database.module';

import { EmbeddingModule } from '../embedding/embedding.module';
import { VectorModule } from '../vector/vector.module';

@Module({
  imports: [
    MulterModule.register({
      dest: './uploads',
    }),

    DatabaseModule,

    EmbeddingModule,

    VectorModule,
  ],

  controllers: [DocumentsController],

  providers: [DocumentsService, ChunkService],

  exports: [DocumentsService],
})
export class DocumentsModule {}
