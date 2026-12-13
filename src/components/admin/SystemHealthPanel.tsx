import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  Mail,
  RefreshCw,
  Server,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';

type DatabaseConnectionState = 'connected' | 'disconnected' | 'connecting' | 'error';

interface AdminSystemHealthResponse {
  checkedAt: string;
  requestId: string;
  database: {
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
    transactionsSupported?: boolean;
  };
  server: {
    status: 'Healthy' | 'Degraded';
    apiStatus: 'Operational';
    apiVersion: 'v1';
    nodeEnv: string;
    uptimeSeconds: number;
    activeStorageMode: 'mongodb-atlas' | 'local-dev' | 'local-fallback' | 'unavailable';
    transactionsSupported?: boolean;
  };
  auth: {
    provider: 'MongoDB + HTTP-only Sessions';
    status: 'Active';
    sessionSecretConfigured: boolean;
  };
  mediaStorage: {
    provider: 'Cloudinary' | 'Local Disk (Dev)';
    configured: boolean;
    status: 'Connected' | 'Local Fallback (Dev)' | 'Not Configured';
    cloudName: string | null;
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

interface SystemHealthPanelProps {
  compact?: boolean;
}

function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'Not yet recorded';
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

function formatStatusLabel(status: DatabaseConnectionState): string {
  switch (status) {
    case 'connected':
      return 'Connected';
    case 'connecting':
      return 'Connecting';
    case 'error':
      return 'Error';
    default:
      return 'Disconnected';
  }
}

export function SystemHealthPanel({ compact = false }: SystemHealthPanelProps) {
  const [health, setHealth] = useState<AdminSystemHealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');

  const runHealthCheck = useCallback(async (manual = false) => {
    if (manual) setChecking(true);
    setError('');
    try {
      const res = await apiFetch<AdminSystemHealthResponse>('/api/v1/admin/system-health', {
        auth: 'admin',
      });
      setHealth(res);
    } catch (err) {
      setError((err as Error).message || 'Unable to verify backend system health.');
    } finally {
      setLoading(false);
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void runHealthCheck(false);
    const interval = window.setInterval(() => {
      void runHealthCheck(false);
    }, 30_000);
    return () => window.clearInterval(interval);
  }, [runHealthCheck]);

  const db = health?.database;
  const isPerfectlyConnected = Boolean(db && db.status === 'connected' && db.pingOk);
  const isErrorState = Boolean(error || db?.status === 'error');
  const isConnecting = db?.status === 'connecting';

  if (compact) {
    return (
      <div
        className="bg-[#141414] border border-white/10 p-4 rounded-sm"
        data-testid="admin-system-health-compact"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-sm flex items-center justify-center border shrink-0 ${
                isPerfectlyConnected
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                  : isErrorState
                    ? 'bg-red-500/15 border-red-500/40 text-red-400'
                    : 'bg-amber-500/10 border-amber-500/35 text-amber-300'
              }`}
            >
              {isPerfectlyConnected ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : isErrorState ? (
                <AlertTriangle className="w-4 h-4" />
              ) : (
                <Database className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-display text-xs font-semibold uppercase tracking-[0.12em] text-white">
                  Database &amp; System Health
                </span>
                <span
                  className={`font-mono text-[11px] font-semibold px-2 py-0.5 rounded-sm border ${
                    isPerfectlyConnected
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : isErrorState
                        ? 'bg-red-500/15 border-red-500/40 text-red-300'
                        : isConnecting
                          ? 'bg-[#D4AF37]/15 border-[#D4AF37]/40 text-[#D4AF37]'
                          : 'bg-amber-500/10 border-amber-500/35 text-amber-300'
                  }`}
                >
                  {loading
                    ? 'Checking...'
                    : isPerfectlyConnected
                      ? 'DATABASE PERFECTLY CONNECTED'
                      : formatStatusLabel(db?.status || 'disconnected').toUpperCase()}
                </span>
              </div>
              <p className="text-[11px] text-neutral-400 mt-1 truncate">
                {error
                  ? error
                  : db
                    ? `${db.provider} · DB: ${db.databaseName} · ${db.statusBanner}${
                        db.pingLatencyMs != null ? ` (${db.pingLatencyMs}ms ping)` : ''
                      } · API: ${health?.server.apiStatus} · Auth: ${health?.auth.status} · Media: ${health?.mediaStorage.status} · Email: ${health?.email.status}`
                    : 'Verifying live server ping...'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void runHealthCheck(true)}
            disabled={checking}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0B0B0B] hover:bg-[#D4AF37] hover:text-[#0B0B0B] text-neutral-200 border border-white/15 text-xs font-medium rounded-sm transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
            <span>{checking ? 'Pinging...' : 'Health Check'}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="bg-[#141414] border border-white/10 p-5 rounded-sm space-y-5"
      data-testid="admin-system-health-panel"
    >
      {/* Header & Manual Ping Action */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-white/10">
        <div>
          <h3 className="font-display text-sm font-semibold text-white flex items-center gap-2">
            <Database className="w-4 h-4 text-[#D4AF37]" />
            <span>Database &amp; System Health (Live Backend Verification)</span>
          </h3>
          <p className="text-xs text-neutral-400 mt-1">
            Verified via <code className="font-mono text-[#D4AF37]">GET /api/v1/admin/system-health</code> using a real server-side MongoDB ping · Auto-refreshes every 30s
          </p>
        </div>

        <button
          type="button"
          onClick={() => void runHealthCheck(true)}
          disabled={checking}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
          <span>{checking ? 'Running Health Check...' : 'Run Health Check'}</span>
        </button>
      </div>

      {/* Authoritative MongoDB Connection Banner */}
      {loading ? (
        <div className="h-16 bg-[#0B0B0B] border border-white/10 rounded-sm animate-pulse" />
      ) : (
        <div
          className={`p-4 rounded-sm border flex flex-wrap items-center justify-between gap-4 ${
            isPerfectlyConnected
              ? 'bg-emerald-500/10 border-emerald-500/40'
              : isErrorState
                ? 'bg-red-500/10 border-red-500/40'
                : 'bg-amber-500/10 border-amber-500/35'
          }`}
        >
          <div className="flex items-start gap-3">
            {isPerfectlyConnected ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            ) : isErrorState ? (
              <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
            ) : (
              <WifiOff className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
            )}
            <div>
              <p
                className={`font-display text-sm font-semibold tracking-wide ${
                  isPerfectlyConnected
                    ? 'text-emerald-300'
                    : isErrorState
                      ? 'text-red-300'
                      : 'text-amber-200'
                }`}
              >
                {isPerfectlyConnected
                  ? 'DATABASE PERFECTLY CONNECTED'
                  : db
                    ? `Database Connection: ${formatStatusLabel(db.status)}`
                    : 'Database Health Check Unavailable'}
              </p>
              <p className="text-xs text-neutral-300 mt-1">
                {error
                  ? error
                  : isPerfectlyConnected
                    ? `Database Perfectly Connected — MongoDB Atlas (${db?.databaseName}) responded to live server ping in ${db?.pingLatencyMs ?? 0}ms.`
                    : db?.lastError || db?.statusBanner || 'Set MONGODB_URI in your server environment to connect MongoDB Atlas.'}
              </p>
            </div>
          </div>

          <div className="text-right font-mono text-[11px] text-neutral-300">
            <p>
              Status:{' '}
              <span
                className={
                  isPerfectlyConnected
                    ? 'text-emerald-300 font-semibold'
                    : isErrorState
                      ? 'text-red-300 font-semibold'
                      : 'text-amber-300 font-semibold'
                }
              >
                {formatStatusLabel(db?.status || 'disconnected')}
              </span>
            </p>
            <p className="text-neutral-400 mt-0.5">
              Ping: {db?.pingOk ? `OK (${db.pingLatencyMs ?? 0}ms)` : 'Unavailable'}
            </p>
          </div>
        </div>
      )}

      {/* Detailed Infrastructure Diagnostics Grid */}
      {health && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="bg-[#0B0B0B] border border-white/10 p-3.5 rounded-sm space-y-1">
              <p className="text-neutral-400 flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Database Provider</span>
              </p>
              <p className="text-white font-semibold font-mono">{health.database.provider}</p>
              <p className="text-[11px] text-neutral-400">
                DB Name: <span className="font-mono text-neutral-200">{health.database.databaseName}</span>
              </p>
              <p className="text-[11px] text-neutral-500">
                Schemas: {health.database.definedCollectionsCount} Mongoose collections
                {health.database.liveCollectionsCount != null
                  ? ` (${health.database.liveCollectionsCount} live)`
                  : ''}
              </p>
            </div>

            <div className="bg-[#0B0B0B] border border-white/10 p-3.5 rounded-sm space-y-1">
              <p className="text-neutral-400 flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Server &amp; API Health</span>
              </p>
              <p
                className={`font-semibold font-mono ${
                  health.server.status === 'Healthy' ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                {health.server.status} · API {health.server.apiStatus}
              </p>
              <p className="text-[11px] text-neutral-400">
                API Version: <span className="font-mono text-neutral-200">{health.server.apiVersion}</span> · Env:{' '}
                <span className="font-mono text-neutral-200">{health.server.nodeEnv}</span>
              </p>
              <p className="text-[11px] text-neutral-500">
                Active Store: <span className="font-mono">{health.server.activeStorageMode}</span>
              </p>
            </div>

            <div className="bg-[#0B0B0B] border border-white/10 p-3.5 rounded-sm space-y-1">
              <p className="text-neutral-400 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>MongoDB Auth &amp; Media Storage</span>
              </p>
              <p className="font-semibold font-mono text-emerald-400">
                Auth: {health.auth.status}
              </p>
              <p className="text-[11px] text-neutral-400">
                Media:{' '}
                <span
                  className={`font-mono ${
                    health.mediaStorage.configured ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {health.mediaStorage.provider} ({health.mediaStorage.status})
                </span>
              </p>
              <p className="text-[11px] text-neutral-500 truncate">
                {health.mediaStorage.cloudName
                  ? `Cloud: ${health.mediaStorage.cloudName}`
                  : health.auth.sessionSecretConfigured
                    ? 'Signed HTTP-only Sessions Active'
                    : 'Dev Session Secret'}
              </p>
            </div>

            <div className="bg-[#0B0B0B] border border-white/10 p-3.5 rounded-sm space-y-1">
              <p className="text-neutral-400 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Email &amp; Cache Services</span>
              </p>
              <p
                className={`font-semibold font-mono ${
                  health.email.configured ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                Resend: {health.email.status}
              </p>
              <p className="text-[11px] text-neutral-400">
                Redis Cache: <span className="font-mono text-neutral-200">{health.cache.status}</span>
              </p>
              <p className="text-[11px] text-neutral-500 truncate">
                Mobile API: {health.mobileApi.enabled ? 'Enabled' : 'Paused'} ({health.mobileApi.activeKeysCount} keys)
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-white/10 text-[11px] text-neutral-400">
            <div className="flex items-center gap-2">
              <Activity className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
              <span>
                Last Successful Connection:{' '}
                <span className="font-mono text-neutral-200">
                  {formatTimestamp(health.database.lastSuccessfulConnectionAt)}
                </span>
              </span>
            </div>
            <div>
              Last Health Check:{' '}
              <span className="font-mono text-neutral-200">
                {formatTimestamp(health.database.lastHealthCheckAt)}
              </span>
            </div>
            <div className="sm:text-right">
              Request ID: <span className="font-mono text-neutral-300">{health.requestId}</span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
