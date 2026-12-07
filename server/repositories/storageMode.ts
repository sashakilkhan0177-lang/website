/**
 * Storage Mode Resolution & Concurrency Mutex (`server/repositories/storageMode.ts`)
 *
 * PRODUCTION SAFETY RULE:
 * - In `NODE_ENV=production`, local file storage is STRICTLY PROHIBITED.
 * - If MongoDB Atlas is unavailable in production, every repository operation fails safely
 *   with `DatabaseUnavailableError` (HTTP 503) — never silently switching to another store.
 * - Local dev storage is only permitted when `NODE_ENV !== 'production'` AND
 *   `ALLOW_LOCAL_DEV_STORAGE` is enabled AND `MONGODB_URI` is unset.
 */
import { getServerConfig } from '../config';
import { mongoLifecycle } from '../services/mongoLifecycle';
import { DatabaseUnavailableError } from '../utils';

export type ActiveStorageMode = 'mongodb' | 'local-dev' | 'unavailable';

export function resolveActiveStorageMode(rawEnv: NodeJS.ProcessEnv = process.env): ActiveStorageMode {
  const cfg = getServerConfig(rawEnv);

  if (mongoLifecycle.isConnected) {
    return 'mongodb';
  }

  // Never silently fall back if MONGODB_URI was configured or if running in production
  if (cfg.app.isProduction) {
    return 'unavailable';
  }

  if (cfg.database.mongodbUri) {
    // Explicit MongoDB URI configured but connection is currently down — do not silently switch stores
    return 'unavailable';
  }

  if (!cfg.database.allowLocalDevStorage) {
    return 'unavailable';
  }

  return 'local-dev';
}

export function assertDatabaseAvailable(
  rawEnv: NodeJS.ProcessEnv = process.env,
): 'mongodb' | 'local-dev' {
  const mode = resolveActiveStorageMode(rawEnv);
  if (mode === 'unavailable') {
    const cfg = getServerConfig(rawEnv);
    if (cfg.app.isProduction) {
      throw new DatabaseUnavailableError(
        'Primary MongoDB Atlas database is unavailable in production mode. Service requests are paused safely.',
      );
    }
    if (cfg.database.mongodbUri) {
      throw new DatabaseUnavailableError(
        'Configured MongoDB Atlas database is currently disconnected. Refusing silent fallback.',
      );
    }
    throw new DatabaseUnavailableError(
      'Database is not configured and local development storage is disabled (ALLOW_LOCAL_DEV_STORAGE=false).',
    );
  }
  return mode;
}

/**
 * Per-key asynchronous mutex to serialize critical sections (e.g. concurrent inventory
 * deductions or duplicate idempotency key submissions) cleanly without race conditions.
 */
const keyLocks = new Map<string, Promise<void>>();

export async function withConcurrencyLock<T>(key: string, work: () => Promise<T>): Promise<T> {
  const previous = keyLocks.get(key) || Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = previous.then(() => current);
  keyLocks.set(key, chained);

  await previous;
  try {
    return await work();
  } finally {
    release();
    if (keyLocks.get(key) === chained) {
      keyLocks.delete(key);
    }
  }
}
