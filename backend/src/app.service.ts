import { Injectable } from '@nestjs/common';
import { DatabaseService } from './database/database.service';
import { VectorService } from './vector/vector.service';

@Injectable()
export class AppService {
  constructor(
    private readonly db: DatabaseService,
    private readonly vector: VectorService,
  ) {}

  getHello(): string {
    return 'AFI Assistant Marchés Publics API';
  }

  async health() {
    let database: { ok: boolean; error?: string };
    try {
      await this.db.$queryRaw`SELECT 1`;
      database = { ok: true };
    } catch (error: any) {
      database = { ok: false, error: error?.message };
    }
    const vectorStore = await this.vector.health();
    return {
      status: database.ok && vectorStore.ok ? 'ok' : 'degraded',
      database,
      vectorStore,
    };
  }
}
