/**
 * MongoDB Atlas Connection Lifecycle, Serverless Global Caching, Ping Verification & Transaction Guard
 *
 * SECURITY & HONESTY RULES:
 * - Never report "Connected" unless Mongoose readyState === 1 AND a live `ping` command succeeds.
 * - Never claim MongoDB transactions are active unless verified against a real replica set / sharded cluster.
 * - Never expose MONGODB_URI, credentials, hostnames, or private IP addresses in health payloads or errors.
 * - Uses globalThis caching so Vercel Serverless containers reuse warm connections and coalesce concurrent cold starts.
 */

import mongoose, { type ClientSession } from 'mongoose';
import { getServerConfig } from '../../config/env';
import {
  BRELVANO_MONGOOSE_COLLECTIONS,
  EXTENDED_MONGOOSE_MODELS,
  ProductModel,
} from '../models';

export type DatabaseConnectionState = 'connected' | 'disconnected' | 'connecting' | 'error';

export interface DatabaseHealthSnapshot {
  provider: 'MongoDB Atlas';
  configured: boolean;
  status: DatabaseConnectionState;
  statusBanner: string;
  databaseName: string;
  pingOk: boolean;
  pingLatencyMs: number | null;
  lastSuccessfulConnectionAt: string | null;
  lastHealthCheckAt: string;
  lastError: string | null;
  definedCollectionsCount: number;
  liveCollectionsCount: number | null;
  transactionsSupported: boolean;
  reconnectAttempts: number;
}

export interface TransactionContext {
  session?: ClientSession;
  usedNativeTransaction: boolean;
  registerRollback: (undo: () => Promise<void> | void) => void;
}

interface GlobalMongoCache {
  connectPromise: Promise<boolean> | null;
  indexesEnsured: boolean;
}

const globalForMongo = globalThis as typeof globalThis & {
  __brelvanoMongo?: GlobalMongoCache;
};

function getGlobalMongoCache(): GlobalMongoCache {
  if (!globalForMongo.__brelvanoMongo) {
    globalForMongo.__brelvanoMongo = {
      connectPromise: null,
      indexesEnsured: false,
    };
  }
  return globalForMongo.__brelvanoMongo;
}

export function sanitizeDatabaseError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Database unavailable');
  return raw
    .replace(/mongodb(\+srv)?:\/\/[^\s)]+/gi, '[mongodb-uri-redacted]')
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, '[ip-redacted]')
    .slice(0, 220);
}

function isTransientMongoError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const labels = (err as { errorLabels?: string[] }).errorLabels;
  if (
    Array.isArray(labels) &&
    (labels.includes('TransientTransactionError') || labels.includes('UnknownTransactionCommitResult'))
  ) {
    return true;
  }
  const msg = err instanceof Error ? err.message : '';
  return msg.includes('WriteConflict') || msg.includes('TransientTransactionError');
}

export class MongoLifecycleManager {
  private state: DatabaseConnectionState = 'disconnected';
  private lastSuccessfulConnectionAt: string | null = null;
  private lastHealthCheckAt: string = new Date().toISOString();
  private lastError: string | null = null;
  private listenersAttached = false;
  private transactionsSupportedFlag = false;
  private replicaSetChecked = false;
  private reconnectAttempts = 0;

  private attachListeners() {
    if (this.listenersAttached) return;
    this.listenersAttached = true;

    mongoose.connection.on('connected', () => {
      this.state = 'connected';
      this.lastSuccessfulConnectionAt = new Date().toISOString();
      this.lastError = null;
    });
    mongoose.connection.on('connecting', () => {
      this.state = 'connecting';
    });
    mongoose.connection.on('disconnected', () => {
      this.transactionsSupportedFlag = false;
      getGlobalMongoCache().indexesEnsured = false;
      if (this.state !== 'error') {
        this.state = 'disconnected';
      }
    });
    mongoose.connection.on('error', (err) => {
      this.state = 'error';
      this.transactionsSupportedFlag = false;
      this.lastError = sanitizeDatabaseError(err);
    });
  }

  private async detectReplicaSetSupport(): Promise<boolean> {
    if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
      this.transactionsSupportedFlag = false;
      this.replicaSetChecked = false;
      return false;
    }
    try {
      const hello = (await mongoose.connection.db.admin().command({ hello: 1 })) as {
        setName?: string;
        msg?: string;
      };
      this.transactionsSupportedFlag = Boolean(hello?.setName || hello?.msg === 'isdbgrid');
    } catch {
      this.transactionsSupportedFlag = false;
    }
    this.replicaSetChecked = true;
    return this.transactionsSupportedFlag;
  }

  private logConnectionFailure(context: string, err: unknown): void {
    const safeMsg = sanitizeDatabaseError(err);
    this.lastError = safeMsg;
    if (process.env.NODE_ENV !== 'test') {
      console.error(`[Brelvano MongoDB] ${context}: ${safeMsg}`);
    }
  }

  async connect(overrideUri?: string, overrideDbName?: string): Promise<boolean> {
    const cfg = getServerConfig();
    const uri = (overrideUri ?? cfg.database.mongodbUri).trim();
    const dbName = (overrideDbName ?? cfg.database.dbName) || 'brelvano';
    const cache = getGlobalMongoCache();

    if (!uri) {
      this.state = 'disconnected';
      this.lastError = null;
      this.transactionsSupportedFlag = false;
      return false;
    }

    if (mongoose.connection.readyState === 1) {
      this.state = 'connected';
      this.lastError = null;
      return true;
    }

    if (cache.connectPromise) {
      return cache.connectPromise;
    }

    this.attachListeners();
    this.state = 'connecting';
    this.lastError = null;

    cache.connectPromise = (async () => {
      const startedAt = Date.now();
      const maxAttempts = 2;

      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
          if (mongoose.connection.readyState === 3) {
            await mongoose.disconnect().catch(() => {});
          }

          await mongoose.connect(uri, {
            dbName,
            maxPoolSize: 10,
            minPoolSize: 0,
            maxIdleTimeMS: 45_000,
            serverSelectionTimeoutMS: attempt === 1 ? 6500 : 4500,
            connectTimeoutMS: attempt === 1 ? 6500 : 4500,
            socketTimeoutMS: 30_000,
            retryWrites: true,
          });

          this.state = 'connected';
          this.lastSuccessfulConnectionAt = new Date().toISOString();
          this.lastHealthCheckAt = this.lastSuccessfulConnectionAt;
          this.lastError = null;
          this.reconnectAttempts = 0;
          return true;
        } catch (err) {
          this.state = 'error';
          this.transactionsSupportedFlag = false;
          this.replicaSetChecked = false;
          this.lastHealthCheckAt = new Date().toISOString();
          this.logConnectionFailure(`Connection attempt ${attempt}/${maxAttempts} failed`, err);

          const elapsed = Date.now() - startedAt;
          // Retry once quickly only if the failure happened fast (e.g., transient socket/DNS reset)
          if (attempt < maxAttempts && elapsed < 3500) {
            this.reconnectAttempts += 1;
            await new Promise((resolve) => setTimeout(resolve, 250));
            continue;
          }
          return false;
        }
      }
      return false;
    })().finally(() => {
      cache.connectPromise = null;
    });

    return cache.connectPromise;
  }

  async reconnect(overrideUri?: string, overrideDbName?: string): Promise<boolean> {
    this.reconnectAttempts += 1;
    if (mongoose.connection.readyState === 1) {
      try {
        await mongoose.connection.db?.admin().command({ ping: 1 });
        return true;
      } catch (err) {
        this.logConnectionFailure('Live ping failed during reconnect check', err);
        await this.disconnect().catch(() => {});
      }
    }
    return this.connect(overrideUri, overrideDbName);
  }

  async ensureModelIndexes(): Promise<void> {
    const cache = getGlobalMongoCache();
    if (cache.indexesEnsured || !this.isConnected) return;
    const models = Object.values(EXTENDED_MONGOOSE_MODELS);
    await Promise.all(
      models.map((m) =>
        m.createIndexes().catch(() => {
          // Non-fatal if an index already exists with slightly different options
        }),
      ),
    );
    cache.indexesEnsured = true;
  }

  get isConnected(): boolean {
    return mongoose.connection.readyState === 1;
  }

  get transactionsSupported(): boolean {
    return this.isConnected && this.transactionsSupportedFlag;
  }

  get nativeDb() {
    return mongoose.connection.readyState === 1 ? mongoose.connection.db || null : null;
  }

  get lastErrorMessage(): string | null {
    return this.lastError;
  }

  get currentState(): DatabaseConnectionState {
    return this.state;
  }

  async checkHealth(): Promise<DatabaseHealthSnapshot> {
    const cfg = getServerConfig();
    const configured = Boolean(cfg.database.mongodbUri);
    const nowIso = new Date().toISOString();
    this.lastHealthCheckAt = nowIso;

    if (!configured) {
      this.state = 'disconnected';
      this.transactionsSupportedFlag = false;
      return {
        provider: 'MongoDB Atlas',
        configured: false,
        status: 'disconnected',
        statusBanner: 'Database Not Configured (Set MONGODB_URI)',
        databaseName: cfg.database.dbName || 'brelvano',
        pingOk: false,
        pingLatencyMs: null,
        lastSuccessfulConnectionAt: this.lastSuccessfulConnectionAt,
        lastHealthCheckAt: nowIso,
        lastError: 'MONGODB_URI is not configured in server environment variables.',
        definedCollectionsCount: BRELVANO_MONGOOSE_COLLECTIONS.length,
        liveCollectionsCount: null,
        transactionsSupported: false,
        reconnectAttempts: this.reconnectAttempts,
      };
    }

    if (mongoose.connection.readyState === 0) {
      await this.reconnect();
    }

    if (mongoose.connection.readyState === 2) {
      return {
        provider: 'MongoDB Atlas',
        configured: true,
        status: 'connecting',
        statusBanner: 'Connecting to MongoDB Atlas...',
        databaseName: cfg.database.dbName || 'brelvano',
        pingOk: false,
        pingLatencyMs: null,
        lastSuccessfulConnectionAt: this.lastSuccessfulConnectionAt,
        lastHealthCheckAt: nowIso,
        lastError: this.lastError,
        definedCollectionsCount: BRELVANO_MONGOOSE_COLLECTIONS.length,
        liveCollectionsCount: null,
        transactionsSupported: false,
        reconnectAttempts: this.reconnectAttempts,
      };
    }

    if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
      this.state = 'error';
      this.transactionsSupportedFlag = false;
      return {
        provider: 'MongoDB Atlas',
        configured: true,
        status: 'error',
        statusBanner: 'Database Connection Error',
        databaseName: cfg.database.dbName || 'brelvano',
        pingOk: false,
        pingLatencyMs: null,
        lastSuccessfulConnectionAt: this.lastSuccessfulConnectionAt,
        lastHealthCheckAt: nowIso,
        lastError: this.lastError || 'Unable to establish live MongoDB Atlas connection.',
        definedCollectionsCount: BRELVANO_MONGOOSE_COLLECTIONS.length,
        liveCollectionsCount: null,
        transactionsSupported: false,
        reconnectAttempts: this.reconnectAttempts,
      };
    }

    const start = Date.now();
    try {
      await mongoose.connection.db.admin().command({ ping: 1 });
      const latency = Date.now() - start;
      const cols = await mongoose.connection.db.listCollections({}, { nameOnly: true }).toArray();
      await this.detectReplicaSetSupport();
      this.state = 'connected';
      this.lastSuccessfulConnectionAt = nowIso;
      this.lastError = null;

      return {
        provider: 'MongoDB Atlas',
        configured: true,
        status: 'connected',
        statusBanner: 'Database Perfectly Connected',
        databaseName: mongoose.connection.name || cfg.database.dbName || 'brelvano',
        pingOk: true,
        pingLatencyMs: latency,
        lastSuccessfulConnectionAt: this.lastSuccessfulConnectionAt,
        lastHealthCheckAt: nowIso,
        lastError: null,
        definedCollectionsCount: BRELVANO_MONGOOSE_COLLECTIONS.length,
        liveCollectionsCount: cols.length,
        transactionsSupported: this.transactionsSupportedFlag,
        reconnectAttempts: this.reconnectAttempts,
      };
    } catch (err) {
      this.state = 'error';
      this.transactionsSupportedFlag = false;
      this.lastError = sanitizeDatabaseError(err);
      return {
        provider: 'MongoDB Atlas',
        configured: true,
        status: 'error',
        statusBanner: 'Database Ping Failed',
        databaseName: mongoose.connection.name || cfg.database.dbName || 'brelvano',
        pingOk: false,
        pingLatencyMs: null,
        lastSuccessfulConnectionAt: this.lastSuccessfulConnectionAt,
        lastHealthCheckAt: nowIso,
        lastError: this.lastError,
        definedCollectionsCount: BRELVANO_MONGOOSE_COLLECTIONS.length,
        liveCollectionsCount: null,
        transactionsSupported: false,
        reconnectAttempts: this.reconnectAttempts,
      };
    }
  }

  /**
   * Atomic variant stock deduction in MongoDB — prevents race conditions & negative stock.
   */
  async atomicDeductVariantStock(
    productId: string,
    variantId: string,
    quantity: number,
    session?: ClientSession,
  ): Promise<boolean> {
    if (!this.isConnected || quantity <= 0) return false;
    const updated = await ProductModel.findOneAndUpdate(
      {
        id: productId,
        variants: {
          $elemMatch: {
            id: variantId,
            available: true,
            stock: { $gte: quantity },
          },
        },
      },
      {
        $inc: { 'variants.$.stock': -quantity },
      },
      { new: true, session },
    ).lean();
    if (!updated) return false;
    const updatedVariant = (updated as { variants?: Array<{ id: string; stock: number; available: boolean }> })
      .variants?.find((v) => v.id === variantId);
    if (updatedVariant && updatedVariant.stock <= 0 && updatedVariant.available) {
      await ProductModel.updateOne(
        { id: productId, 'variants.id': variantId },
        { $set: { 'variants.$.available': false } },
        { session },
      );
    }
    return true;
  }

  async runTransaction<T>(
    work: (ctx: TransactionContext) => Promise<T>,
    options: { maxRetries?: number } = {},
  ): Promise<T> {
    const maxRetries = Math.max(0, options.maxRetries ?? 2);

    if (this.isConnected && !this.replicaSetChecked) {
      await this.detectReplicaSetSupport();
    }

    if (this.transactionsSupported) {
      let attempt = 0;
      while (true) {
        const session = await mongoose.startSession();
        try {
          let result!: T;
          await session.withTransaction(async () => {
            const ctx: TransactionContext = {
              session,
              usedNativeTransaction: true,
              registerRollback: () => {},
            };
            result = await work(ctx);
          });
          return result;
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (msg.includes('Transaction numbers are only allowed on a replica set')) {
            this.transactionsSupportedFlag = false;
            break;
          }
          if (attempt < maxRetries && isTransientMongoError(err)) {
            attempt += 1;
            continue;
          }
          throw err;
        } finally {
          await session.endSession();
        }
      }
    }

    const rollbackSteps: Array<() => Promise<void> | void> = [];
    const ctx: TransactionContext = {
      session: undefined,
      usedNativeTransaction: false,
      registerRollback: (undo) => {
        rollbackSteps.push(undo);
      },
    };

    try {
      return await work(ctx);
    } catch (err) {
      for (let i = rollbackSteps.length - 1; i >= 0; i -= 1) {
        try {
          await rollbackSteps[i]();
        } catch {
          // Continue rolling back remaining compensating actions
        }
      }
      throw err;
    }
  }

  async withTransactionIfSupported<T>(work: (session?: ClientSession) => Promise<T>): Promise<T> {
    return this.runTransaction((ctx) => work(ctx.session));
  }

  async disconnect(): Promise<void> {
    const cache = getGlobalMongoCache();
    cache.connectPromise = null;
    cache.indexesEnsured = false;
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    this.state = 'disconnected';
    this.transactionsSupportedFlag = false;
    this.replicaSetChecked = false;
  }
}

export const mongoLifecycle = new MongoLifecycleManager();
