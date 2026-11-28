import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  GenerativeModel,
  GoogleGenerativeAI,
  TaskType,
} from '@google/generative-ai';

const BATCH_SIZE = 50;
const MAX_RETRIES = 5;

/**
 * Gemini embeddings (unchanged model: gemini-embedding-001, 3072 dimensions).
 * Adds batching, retry with backoff on rate limits, and the retrieval task
 * types so documents and questions are embedded for search.
 */
@Injectable()
export class EmbeddingService {
  private readonly logger = new Logger(EmbeddingService.name);
  private readonly model: GenerativeModel;

  constructor(configService: ConfigService) {
    const apiKey = configService.get<string>('GEMINI_API_KEY');
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is missing in .env');
    }
    const modelName =
      configService.get<string>('EMBEDDING_MODEL') || 'gemini-embedding-001';

    this.model = new GoogleGenerativeAI(apiKey).getGenerativeModel({
      model: modelName,
    });
  }

  /** Embed a user question. */
  async createEmbedding(text: string): Promise<number[]> {
    if (!text || text.trim().length === 0) {
      throw new Error('Cannot create embedding from empty text');
    }
    const result = await this.withRetry(() =>
      this.model.embedContent({
        content: { role: 'user', parts: [{ text }] },
        taskType: TaskType.RETRIEVAL_QUERY,
      }),
    );
    return result.embedding.values;
  }

  /** Embed document chunks in batches. */
  async createDocumentEmbeddings(
    texts: string[],
    title?: string,
  ): Promise<number[][]> {
    const vectors: number[][] = [];
    for (let i = 0; i < texts.length; i += BATCH_SIZE) {
      const batch = texts.slice(i, i + BATCH_SIZE);
      const result = await this.withRetry(() =>
        this.model.batchEmbedContents({
          requests: batch.map((text) => ({
            content: { role: 'user', parts: [{ text }] },
            taskType: TaskType.RETRIEVAL_DOCUMENT,
            ...(title ? { title } : {}),
          })),
        }),
      );
      vectors.push(...result.embeddings.map((e) => e.values));
      this.logger.log(`Embedded ${vectors.length}/${texts.length} chunks`);
    }
    return vectors;
  }

  private async withRetry<T>(fn: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await fn();
      } catch (error: any) {
        const status = error?.status ?? error?.response?.status;
        const retryable =
          status === 429 ||
          status === 500 ||
          status === 503 ||
          /429|RESOURCE_EXHAUSTED|UNAVAILABLE|fetch failed/i.test(
            String(error?.message),
          );
        if (!retryable || attempt >= MAX_RETRIES) throw error;
        const delay = Math.min(30000, 2000 * 2 ** attempt);
        this.logger.warn(
          `Embedding call failed (${status ?? 'network'}), retry in ${delay} ms`,
        );
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  }
}
