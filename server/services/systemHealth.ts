/**
 * Real Backend Health & Restricted Admin System Diagnostics Service
 *
 * - GET /api/v1/health (Public): minimal status without exposing secrets, URIs, or private IPs
 * - GET /api/v1/admin/system-health (Admin-only): live MongoDB Atlas ping, replica-set transaction
 *   capability, Firebase Auth/Storage, Resend Email, Redis cache, and Mobile API diagnostics.
 */

import type { Request } from 'express';
import { getConfigStatusSummary, getServerConfig } from '../../config/env';
import { db } from '../db';
import {
  deviceTokenRepository,
  mobileApiKeyRepository,
  resolveActiveStorageMode,
  storeSettingsRepository,
} from '../repositories';
import { getFirebaseAdminStatus } from './firebaseAdmin';
import { mongoLifecycle, type DatabaseHealthSnapshot } from './mongoLifecycle';

export interface PublicHealthPayload {
  ok: boolean;
  status: 'healthy' | 'degraded';
  apiVersion: 'v1';
  storageMode: 'mongodb' | 'local-dev' | 'unavailable';
  database: {
    status: DatabaseHealthSnapshot['status'];
    statusBanner: string;
  };
  timestamp: string;
  requestId: string;
}

export interface AdminSystemHealthPayload {
  checkedAt: string;
  requestId: string;
  database: DatabaseHealthSnapshot;
  server: {
    status: 'Healthy' | 'Degraded';
    apiStatus: 'Operational';
    apiVersion: 'v1';
    nodeEnv: string;
    uptimeSeconds: number;
    activeStorageMode: 'mongodb-atlas' | 'local-dev' | 'unavailable';
    transactionsSupported: boolean;
  };
  firebase: {
    configured: boolean;
    projectId: string | null;
    authStatus: 'Active' | 'Not Configured';
    storageStatus: 'Configured' | 'Not Configured';
    adminServiceAccountConfigured: boolean;
  };
  email: {
    provider: 'Resend';
    configured: boolean;
    status: 'Connected' | 'Not Configured';
    fromAddress: string;
  };
  cache: {
    provider: 'Redis';
    configured: boolean;
    status: 'Configured' | 'Optional (Not Configured)';
  };
  mobileApi: {
    enabled: boolean;
    activeKeysCount: number;
    registeredDevicesCount: number;
  };
  payments: {
    codEnabled: boolean;
    bkashConfigured: boolean;
    nagadConfigured: boolean;
  };
}

export async function buildPublicHealth(req: Request): Promise<PublicHealthPayload> {
  const dbHealth = await mongoLifecycle.checkHealth();
  const storageMode = resolveActiveStorageMode();
  const requestId = (req as Request & { requestId?: string }).requestId || 'unknown';
  const healthy = storageMode === 'mongodb' || storageMode === 'local-dev';

  return {
    ok: healthy,
    status: healthy ? 'healthy' : 'degraded',
    apiVersion: 'v1',
    storageMode,
    database: {
      status: dbHealth.status,
      statusBanner: dbHealth.statusBanner,
    },
    timestamp: dbHealth.lastHealthCheckAt,
    requestId,
  };
}

export async function buildAdminSystemHealth(req: Request): Promise<AdminSystemHealthPayload> {
  const dbHealth = await mongoLifecycle.checkHealth();
  const cfg = getServerConfig();
  const envSummary = getConfigStatusSummary();
  const firebaseStatus = getFirebaseAdminStatus();
  const integrations = db.getIntegrationStatus();
  const storageMode = resolveActiveStorageMode();
  const requestId = (req as Request & { requestId?: string }).requestId || 'unknown';

  let activeKeysCount = integrations.mobileApiKeysCount || 0;
  let registeredDevicesCount = integrations.mobileDevicesCount || 0;
  let codEnabled = Boolean(db.state.settings.enabledPayments['Cash on Delivery']);
  let mobileEnabled = integrations.mobileApiEnabled !== false;

  if (storageMode !== 'unavailable') {
    try {
      const [keysCount, devicesCount, settings] = await Promise.all([
        mobileApiKeyRepository.countActive(),
        deviceTokenRepository.count(),
        storeSettingsRepository.get(),
      ]);
      activeKeysCount = keysCount;
      registeredDevicesCount = devicesCount;
      codEnabled = Boolean(settings.enabledPayments['Cash on Delivery']);
      mobileEnabled = settings.mobileApp?.enabled !== false;
    } catch {
      // Non-fatal in health endpoint if database just dropped mid-check
    }
  }

  return {
    checkedAt: dbHealth.lastHealthCheckAt,
    requestId,
    database: dbHealth,
    server: {
      status: storageMode === 'unavailable' || dbHealth.status === 'error' ? 'Degraded' : 'Healthy',
      apiStatus: 'Operational',
      apiVersion: 'v1',
      nodeEnv: cfg.app.nodeEnv,
      uptimeSeconds: Math.floor(process.uptime()),
      activeStorageMode:
        storageMode === 'mongodb'
          ? 'mongodb-atlas'
          : storageMode === 'local-dev'
            ? 'local-dev'
            : 'unavailable',
      transactionsSupported: dbHealth.transactionsSupported,
    },
    firebase: {
      configured: firebaseStatus.configured,
      projectId: firebaseStatus.projectId,
      authStatus: firebaseStatus.authStatus,
      storageStatus: firebaseStatus.storageStatus,
      adminServiceAccountConfigured: firebaseStatus.adminServiceAccountConfigured,
    },
    email: {
      provider: 'Resend',
      configured: envSummary.resendConfigured,
      status: envSummary.resendConfigured ? 'Connected' : 'Not Configured',
      fromAddress: integrations.resendFromEmail,
    },
    cache: {
      provider: 'Redis',
      configured: envSummary.redisConfigured,
      status: envSummary.redisConfigured ? 'Configured' : 'Optional (Not Configured)',
    },
    mobileApi: {
      enabled: mobileEnabled,
      activeKeysCount,
      registeredDevicesCount,
    },
    payments: {
      codEnabled,
      bkashConfigured: envSummary.bkashConfigured,
      nagadConfigured: envSummary.nagadConfigured,
    },
  };
}
