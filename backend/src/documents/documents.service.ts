import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import pdf from 'pdf-parse';
import * as mammoth from 'mammoth';

import { DatabaseService } from '../database/database.service';
import { ChunkService } from './chunk/chunk.service';
import { EmbeddingService } from '../embedding/embedding.service';
import { VectorService } from '../vector/vector.service';
import {
  DocumentMetadataInput,
  LEGAL_STATUSES,
  parseMetadata,
  SOURCE_TYPES,
} from './document-metadata';

export interface RetrievedChunk {
  chunkId: number;
  documentId: number;
  document: string;
  title: string;
  article: string | null;
  content: string;
  score: number;
  sourceType: string;
  sourceTypeLabel: string;
  legalStatus: string;
  legalStatusLabel: string;
  reference: string | null;
  version: string | null;
  issuer: string | null;
  publishedAt: Date | null;
  sourceUrl: string | null;
  validated: boolean;
  /** Assistant scope of the document (Passation, Exécution, DG, Général) */
  product?: string;
}

const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

// Everything except the full extracted text, which can be very large.
const DOCUMENT_LIST_SELECT = {
  id: true,
  name: true,
  product: true,
  type: true,
  size: true,
  status: true,
  sourceType: true,
  title: true,
  reference: true,
  issuer: true,
  publishedAt: true,
  effectiveAt: true,
  version: true,
  legalStatus: true,
  sourceUrl: true,
  validated: true,
  validatedAt: true,
  createdAt: true,
  uploadedBy: { select: { id: true, name: true } },
  _count: { select: { chunks: true } },
} as const;

/**
 * Knowledge base: the DocuMind RAG ingestion pipeline (extract → chunk →
 * embed → store in Qdrant) kept as is, with AFI source metadata, DOCX/TXT
 * support, article-aware chunks and batched embeddings.
 */
@Injectable()
export class DocumentsService {
  private readonly logger = new Logger(DocumentsService.name);

  constructor(
    private databaseService: DatabaseService,
    private chunkService: ChunkService,
    private embeddingService: EmbeddingService,
    private vectorService: VectorService,
  ) {}

  getDocuments() {
    return this.databaseService.document.findMany({
      orderBy: { createdAt: 'desc' },
      select: DOCUMENT_LIST_SELECT,
    });
  }

  getReferenceData() {
    return { sourceTypes: SOURCE_TYPES, legalStatuses: LEGAL_STATUSES };
  }

  /** Semantic search in Qdrant, then enrich with chunk + document metadata. */
  async searchDocuments(
    query: string,
  ): Promise<{ query: string; results: RetrievedChunk[] }> {
    if (!query?.trim()) {
      throw new BadRequestException('Requête vide.');
    }
    const queryVector = await this.embeddingService.createEmbedding(query);
    const hits = await this.vectorService.searchVector(queryVector);

    const scores = new Map(hits.map((h) => [Number(h.id), h.score]));
    const chunks = await this.databaseService.chunk.findMany({
      where: { id: { in: [...scores.keys()] }, document: { status: 'Ready' } },
      include: { document: true },
    });

    const results = chunks
      .map((chunk) => {
        const d = chunk.document;
        return {
          chunkId: chunk.id,
          documentId: d.id,
          document: d.name,
          title: d.title || d.name,
          article: chunk.article,
          content: chunk.content,
          score: scores.get(chunk.id) ?? 0,
          sourceType: d.sourceType,
          sourceTypeLabel:
            SOURCE_TYPES[d.sourceType as keyof typeof SOURCE_TYPES] ??
            d.sourceType,
          legalStatus: d.legalStatus,
          legalStatusLabel:
            LEGAL_STATUSES[d.legalStatus as keyof typeof LEGAL_STATUSES] ??
            d.legalStatus,
          reference: d.reference,
          version: d.version,
          issuer: d.issuer,
          publishedAt: d.publishedAt,
          sourceUrl: d.sourceUrl,
          validated: d.validated,
          product: d.product,
        };
      })
      // Keep Qdrant's relevance order (findMany does not preserve it).
      .sort((a, b) => b.score - a.score);

    return { query, results };
  }

  async uploadDocument(
    file: Express.Multer.File,
    metadataInput: DocumentMetadataInput,
    userId?: number,
  ) {
    if (!file) {
      throw new BadRequestException('Aucun fichier reçu.');
    }
    // Multer decodes multipart file names as latin1.
    const name = Buffer.from(file.originalname, 'latin1').toString('utf8');
    const checksum = createHash('sha256').update(file.buffer).digest('hex');

    const duplicate = await this.databaseService.document.findFirst({
      where: { OR: [{ name }, { checksum }] },
      select: { name: true },
    });
    if (duplicate) {
      throw new ConflictException(
        `Ce document existe déjà dans la base de connaissances (${duplicate.name}).`,
      );
    }

    const content = await this.extractText(file, name);
    const metadata = parseMetadata(metadataInput);

    const document = await this.databaseService.document.create({
      data: {
        name,
        type: file.mimetype,
        size: file.size,
        content,
        checksum,
        status: 'Processing',
        uploadedById: userId ?? null,
        ...metadata,
        title: metadata.title ?? name.replace(/\.[^.]+$/, ''),
      },
    });

    const chunksCreated = await this.indexDocument(document.id);
    const saved = await this.databaseService.document.findUnique({
      where: { id: document.id },
      select: DOCUMENT_LIST_SELECT,
    });
    return {
      message: 'Document indexé avec succès',
      document: saved,
      chunksCreated,
    };
  }

  /** Chunk, embed and store a document's text. Safe to call again (re-index). */
  async indexDocument(documentId: number): Promise<number> {
    const document = await this.databaseService.document.findUnique({
      where: { id: documentId },
      include: { chunks: { select: { id: true } } },
    });
    if (!document) throw new NotFoundException('Document introuvable.');

    await this.vectorService.deleteVectors(document.chunks.map((c) => c.id));
    await this.databaseService.chunk.deleteMany({ where: { documentId } });
    await this.databaseService.document.update({
      where: { id: documentId },
      data: { status: 'Processing' },
    });

    try {
      const pieces = this.chunkService.splitDocument(document.content);
      if (pieces.length === 0) {
        throw new BadRequestException(
          'Aucun texte exploitable dans ce document.',
        );
      }

      const saved = await this.databaseService.chunk.createManyAndReturn({
        data: pieces.map((p) => ({
          documentId,
          content: p.content,
          article: p.article,
          chunkIndex: p.index,
        })),
      });
      saved.sort((a, b) => a.chunkIndex - b.chunkIndex);

      const title = document.title || document.name;
      const vectors = await this.embeddingService.createDocumentEmbeddings(
        saved.map(
          (c) => `${title}${c.article ? ` — ${c.article}` : ''}\n${c.content}`,
        ),
        title,
      );

      await this.vectorService.addVectors(
        saved.map((chunk, i) => ({
          id: chunk.id,
          vector: vectors[i],
          payload: {
            documentId,
            chunkId: chunk.id,
            article: chunk.article,
            sourceType: document.sourceType,
          },
        })),
      );

      await this.databaseService.document.update({
        where: { id: documentId },
        data: { status: 'Ready' },
      });
      this.logger.log(`Document ${documentId} indexed: ${saved.length} chunks`);
      return saved.length;
    } catch (error: any) {
      this.logger.error(
        `Indexing failed for document ${documentId}: ${error?.message}`,
      );
      await this.databaseService.document.update({
        where: { id: documentId },
        data: { status: 'Failed' },
      });
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException(
        "L'indexation a échoué (service d'embeddings ou Qdrant indisponible). Le document est marqué « Échec » et peut être relancé.",
      );
    }
  }

  async updateMetadata(id: number, input: DocumentMetadataInput) {
    await this.findOrThrow(id);
    const metadata = parseMetadata(input);
    return this.databaseService.document.update({
      where: { id },
      data: metadata,
      select: DOCUMENT_LIST_SELECT,
    });
  }

  async setValidated(id: number, validated: boolean) {
    await this.findOrThrow(id);
    return this.databaseService.document.update({
      where: { id },
      data: { validated, validatedAt: validated ? new Date() : null },
      select: DOCUMENT_LIST_SELECT,
    });
  }

  async getStats() {
    const [
      totalDocuments,
      readyDocuments,
      failedDocuments,
      processingDocuments,
      validatedDocuments,
      chunks,
      byType,
    ] = await Promise.all([
      this.databaseService.document.count(),
      this.databaseService.document.count({ where: { status: 'Ready' } }),
      this.databaseService.document.count({ where: { status: 'Failed' } }),
      this.databaseService.document.count({ where: { status: 'Processing' } }),
      this.databaseService.document.count({ where: { validated: true } }),
      this.databaseService.chunk.count(),
      this.databaseService.document.groupBy({
        by: ['sourceType'],
        _count: { _all: true },
      }),
    ]);

    return {
      totalDocuments,
      readyDocuments,
      // kept for the DocuMind dashboard contract
      approvedDocuments: readyDocuments,
      failedDocuments,
      processingDocuments,
      validatedDocuments,
      chunks,
      documentsBySourceType: Object.fromEntries(
        byType.map((g) => [g.sourceType, g._count._all]),
      ),
      vectorStore: await this.vectorService.health(),
    };
  }

  async deleteDocument(id: number) {
    const document = await this.databaseService.document.findUnique({
      where: { id },
      include: { chunks: { select: { id: true } } },
    });
    if (!document) throw new NotFoundException('Document introuvable.');

    await this.vectorService.deleteVectors(document.chunks.map((c) => c.id));
    await this.databaseService.document.delete({ where: { id } });

    return { message: 'Document supprimé', deletedDocument: document.name };
  }

  private async findOrThrow(id: number) {
    const doc = await this.databaseService.document.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!doc) throw new NotFoundException('Document introuvable.');
    return doc;
  }

  private async extractText(
    file: Express.Multer.File,
    name: string,
  ): Promise<string> {
    const ext = name.split('.').pop()?.toLowerCase();
    let text = '';
    try {
      if (file.mimetype === 'application/pdf' || ext === 'pdf') {
        text = (await pdf(file.buffer)).text;
      } else if (file.mimetype === DOCX_MIME || ext === 'docx') {
        text = (await mammoth.extractRawText({ buffer: file.buffer })).value;
      } else if (
        ['txt', 'md'].includes(ext ?? '') ||
        file.mimetype.startsWith('text/')
      ) {
        text = file.buffer.toString('utf8');
      } else {
        throw new BadRequestException(
          'Format non pris en charge. Formats acceptés : PDF, DOCX, TXT, MD.',
        );
      }
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException(
        "Impossible d'extraire le texte de ce fichier.",
      );
    }

    if (text.replace(/\s/g, '').length < 50) {
      throw new BadRequestException(
        "Aucun texte exploitable n'a été extrait. Le document est peut-être numérisé (OCR non disponible dans cette version).",
      );
    }
    return text;
  }
}
