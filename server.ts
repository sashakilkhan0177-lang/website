/**
 * Brelvano Server Entrypoint (`server.ts`)
 *
 * Validates environment configuration via Zod, initializes Express from `server/app.ts`,
 * attaches Vite dev middleware (or production static dist), connects MongoDB Atlas,
 * and registers graceful SIGINT/SIGTERM shutdown.
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import express from 'express';
import { getServerConfig, validateServerEnv } from './config/env';
import { createApp } from './server/app';
import { db } from './server/db';
import { logStructured } from './server/middleware/observability';
import { resolveActiveStorageMode } from './server/repositories';

// Fail-fast Zod environment validation on startup (never logs secret values)
const envValidation = validateServerEnv();
if (!envValidation.ok) {
  logStructured('error', 'Server environment validation failed', { errors: envValidation.errors });
  throw new Error(`Invalid server environment configuration: ${envValidation.errors.join('; ')}`);
}
for (const warning of envValidation.warnings) {
  logStructured('warn', warning);
}

const serverConfig = getServerConfig();
const app = createApp();

async function startServer() {
  await db.ensureInitialized();

  const isProd = serverConfig.app.isProduction;
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = serverConfig.app.port;
  const httpServer = app.listen(port, '0.0.0.0', () => {
    logStructured('info', 'Brelvano server started', {
      port,
      nodeEnv: serverConfig.app.nodeEnv,
      storageMode: resolveActiveStorageMode(),
      apiVersion: 'v1',
    });
  });

  let shuttingDown = false;
  const gracefulShutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logStructured('info', 'Graceful shutdown initiated', { signal });
    httpServer.close(async () => {
      try {
        await db.disconnect();
        logStructured('info', 'Database disconnected cleanly');
      } catch (err) {
        logStructured('error', 'Error disconnecting database during shutdown', {
          error: err instanceof Error ? err.message : String(err),
        });
      } finally {
        process.exit(0);
      }
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.once('SIGINT', () => void gracefulShutdown('SIGINT'));
  process.once('SIGTERM', () => void gracefulShutdown('SIGTERM'));
}

if (!process.env.VERCEL) {
  startServer().catch((err) => {
    logStructured('error', 'Failed to start Brelvano server', {
      error: err instanceof Error ? err.message : String(err),
    });
    process.exit(1);
  });
}

export default app;
