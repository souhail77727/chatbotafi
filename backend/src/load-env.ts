/**
 * Load machine-specific overrides from .env.local before anything else.
 * Must be the first import of main.ts: @prisma/client reads .env on import,
 * and environment variables that are already set are never overridden.
 */
import { config } from 'dotenv';

config({ path: '.env.local', override: true, quiet: true } as any);
