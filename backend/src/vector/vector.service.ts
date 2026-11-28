import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { QdrantClient } from '@qdrant/js-client-rest';

export interface VectorPoint {
  id: number;
  vector: number[];
  payload: Record<string, unknown>;
}

/**
 * Qdrant storage (unchanged design: one point per chunk, point id = chunk id,
 * cosine distance, 3072 dimensions). URL, collection and thresholds now come
 * from the environment.
 */
@Injectable()
export class VectorService implements OnModuleInit {
  private readonly logger = new Logger(VectorService.name);
  private readonly client: QdrantClient;
  private readonly collectionName: string;
  private readonly vectorSize: number;
  private readonly searchLimit: number;
  private readonly scoreThreshold: number;

  constructor(config: ConfigService) {
    this.client = new QdrantClient({
      url: config.get<string>('QDRANT_URL') || 'http://localhost:6333',
      apiKey: config.get<string>('QDRANT_API_KEY') || undefined,
    });
    this.collectionName =
      config.get<string>('QDRANT_COLLECTION') || 'afi_documents';
    this.vectorSize = Number(config.get('EMBEDDING_DIMENSIONS') || 3072);
    this.searchLimit = Number(config.get('RAG_TOP_K') || 8);
    this.scoreThreshold = Number(config.get('RAG_SCORE_THRESHOLD') || 0.6);
  }

  async onModuleInit() {
    try {
      await this.ensureCollection();
    } catch (error: any) {
      // Do not crash the API: chat will report the knowledge base as unavailable.
      this.logger.error(`Qdrant unavailable at startup: ${error?.message}`);
    }
  }

  private async ensureCollection() {
    const { collections } = await this.client.getCollections();
    if (!collections.some((c) => c.name === this.collectionName)) {
      await this.client.createCollection(this.collectionName, {
        vectors: { size: this.vectorSize, distance: 'Cosine' },
      });
      this.logger.log(`Qdrant collection "${this.collectionName}" created`);
    }
    const { count } = await this.client.count(this.collectionName, {
      exact: true,
    });
    this.logger.log(
      `Qdrant collection "${this.collectionName}": ${count} points`,
    );
  }

  async health() {
    try {
      const { count } = await this.client.count(this.collectionName, {
        exact: true,
      });
      return { ok: true, collection: this.collectionName, points: count };
    } catch (error: any) {
      return {
        ok: false,
        collection: this.collectionName,
        error: error?.message,
      };
    }
  }

  async addVector(
    id: number,
    vector: number[],
    payload: Record<string, unknown>,
  ) {
    await this.addVectors([{ id, vector, payload }]);
  }

  async addVectors(points: VectorPoint[]) {
    await this.ensureCollection();
    for (let i = 0; i < points.length; i += 100) {
      await this.client.upsert(this.collectionName, {
        wait: true,
        points: points.slice(i, i + 100),
      });
    }
  }

  async searchVector(vector: number[]) {
    return this.client.search(this.collectionName, {
      vector,
      limit: this.searchLimit,
      score_threshold: this.scoreThreshold,
      with_payload: false,
    });
  }

  async deleteVector(id: number) {
    await this.deleteVectors([id]);
  }

  async deleteVectors(ids: number[]) {
    if (ids.length === 0) return;
    await this.client.delete(this.collectionName, { wait: true, points: ids });
  }
}
