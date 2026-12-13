import type { IncomingMessage, ServerResponse } from 'http';
import type { Express } from 'express';
import { validateServerEnv } from '../config/env';
import { createApp } from './app';
import { db } from './db';
import { logStructured } from './middleware/observability';

let cachedApp: Express | null = null;

function getApp(): Express {
  if (!cachedApp) {
    const envValidation = validateServerEnv();
    if (!envValidation.ok) {
      throw new Error(`Invalid server configuration: ${envValidation.errors.join('; ')}`);
    }
    for (const warning of envValidation.warnings) {
      logStructured('warn', warning);
    }
    cachedApp = createApp();
  }
  return cachedApp;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    await db.ensureInitialized();
    const app = getApp();
    await new Promise<void>((resolve, reject) => {
      res.once('finish', resolve);
      res.once('close', resolve);
      (app as unknown as (req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void) => void)(
        req,
        res,
        (err?: unknown) => {
          if (err) reject(err);
          else resolve();
        },
      );
    });
  } catch (err) {
    logStructured('error', 'Vercel serverless request failed', {
      error: err instanceof Error ? err.message : String(err),
    });
    if (!res.headersSent) {
      res.statusCode = 503;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          error:
            err instanceof Error
              ? err.message
              : 'Unable to initialize Brelvano store server.',
        }),
      );
    }
  }
}
