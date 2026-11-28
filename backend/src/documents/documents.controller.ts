import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { DocumentsService } from './documents.service';
import type { DocumentMetadataInput } from './document-metadata';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.decorators';

@Controller('documents')
export class DocumentsController {
  constructor(private readonly documentsService: DocumentsService) {}

  @Get()
  getDocuments() {
    return this.documentsService.getDocuments();
  }

  @Get('stats')
  getStats() {
    return this.documentsService.getStats();
  }

  @Get('reference-data')
  getReferenceData() {
    return this.documentsService.getReferenceData();
  }

  @Get('search')
  searchDocuments(@Query('query') query: string) {
    return this.documentsService.searchDocuments(query);
  }

  @Roles('ADMIN')
  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 25 * 1024 * 1024 },
    }),
  )
  uploadDocument(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: DocumentMetadataInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.documentsService.uploadDocument(file, body, user.id);
  }

  @Roles('ADMIN')
  @Patch(':id')
  updateMetadata(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: DocumentMetadataInput,
  ) {
    return this.documentsService.updateMetadata(id, body);
  }

  @Roles('ADMIN')
  @Post(':id/validate')
  validate(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { validated?: boolean },
  ) {
    return this.documentsService.setValidated(id, body?.validated !== false);
  }

  @Roles('ADMIN')
  @Post(':id/reindex')
  async reindex(@Param('id', ParseIntPipe) id: number) {
    const chunksCreated = await this.documentsService.indexDocument(id);
    return { message: 'Document réindexé', chunksCreated };
  }

  @Roles('ADMIN')
  @Delete(':id')
  deleteDocument(@Param('id', ParseIntPipe) id: number) {
    return this.documentsService.deleteDocument(id);
  }
}
