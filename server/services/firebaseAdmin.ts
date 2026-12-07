/**
 * Firebase Admin SDK Integration (Server-Side ID Token Verification & Status)
 *
 * - Initializes with projectId from FIREBASE_PROJECT_ID or firebase-applet-config.json.
 * - Uses cert() ONLY if FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY are explicitly provided.
 * - Verifying Firebase ID tokens via verifyIdToken(token) works cleanly without requiring IAM roles.
 * - Never logs private keys or service account credentials.
 */

import fs from 'fs';
import path from 'path';
import { cert, getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getServerConfig } from '../../config/env';

interface FirebaseAppletConfig {
  projectId?: string;
  storageBucket?: string;
  firestoreDatabaseId?: string;
}

function readAppletFirebaseConfig(): FirebaseAppletConfig {
  try {
    const file = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(file)) return {};
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as FirebaseAppletConfig;
    if (!parsed.projectId || parsed.projectId === 'remixed-project-id') return {};
    return parsed;
  } catch {
    return {};
  }
}

export function getResolvedFirebaseConfig() {
  const envCfg = getServerConfig().firebase;
  const appletCfg = readAppletFirebaseConfig();
  const projectId = envCfg.projectId || appletCfg.projectId || '';
  const storageBucket = envCfg.storageBucket || appletCfg.storageBucket || '';
  const hasServiceAccount = Boolean(projectId && envCfg.clientEmail && envCfg.privateKey);
  return {
    projectId,
    storageBucket,
    firestoreDatabaseId: appletCfg.firestoreDatabaseId || '',
    hasServiceAccount,
    configured: Boolean(projectId),
  };
}

let cachedApp: App | null = null;

export function getFirebaseAdminApp(): App | null {
  if (cachedApp) return cachedApp;
  const existing = getApps();
  if (existing.length > 0) {
    cachedApp = getApp();
    return cachedApp;
  }

  const resolved = getResolvedFirebaseConfig();
  if (!resolved.projectId) return null;

  const envCfg = getServerConfig().firebase;
  try {
    if (resolved.hasServiceAccount) {
      cachedApp = initializeApp({
        projectId: resolved.projectId,
        storageBucket: resolved.storageBucket || undefined,
        credential: cert({
          projectId: resolved.projectId,
          clientEmail: envCfg.clientEmail,
          privateKey: envCfg.privateKey,
        }),
      });
    } else {
      // ProjectId-only initialization supports verifyIdToken(token) without IAM permissions
      cachedApp = initializeApp({
        projectId: resolved.projectId,
        storageBucket: resolved.storageBucket || undefined,
      });
    }
    return cachedApp;
  } catch {
    return null;
  }
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}

export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser | null> {
  const clean = String(idToken || '').trim();
  if (!clean || clean.length < 32) return null;
  const app = getFirebaseAdminApp();
  if (!app) return null;

  try {
    const decoded = await getAuth(app).verifyIdToken(clean);
    if (!decoded.uid || !decoded.email) return null;
    return {
      uid: decoded.uid,
      email: decoded.email.toLowerCase(),
      emailVerified: Boolean(decoded.email_verified),
      name: typeof decoded.name === 'string' ? decoded.name : undefined,
    };
  } catch {
    return null;
  }
}

export function getFirebaseAdminStatus() {
  const resolved = getResolvedFirebaseConfig();
  const initialized = Boolean(getFirebaseAdminApp());
  return {
    configured: resolved.configured,
    projectId: resolved.projectId || null,
    authStatus: resolved.configured && initialized ? ('Active' as const) : ('Not Configured' as const),
    storageStatus: resolved.storageBucket ? ('Configured' as const) : ('Not Configured' as const),
    storageBucketConfigured: Boolean(resolved.storageBucket),
    adminServiceAccountConfigured: resolved.hasServiceAccount,
  };
}
