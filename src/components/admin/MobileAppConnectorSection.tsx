import { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Smartphone, Trash2 } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import type {
  MobileAppConfig,
  MobileAppPlatform,
  PublicMobileAppClientKey,
} from '../../shared/types';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';

interface MobileSummaryResponse {
  apiBaseUrl: string;
  openApiUrl: string;
  configEndpointUrl: string;
  authProvider: 'mongodb';
  cloudinaryConfigured: boolean;
  envApiKeyConfigured: boolean;
  allowedOriginsConfigured: boolean;
  mobileConfig: MobileAppConfig;
  apiKeys: PublicMobileAppClientKey[];
  devices: Array<{
    id: string;
    platform: MobileAppPlatform;
    deviceName: string;
    appVersion: string;
    email: string;
    tokenPreview: string;
    updatedAt: string;
  }>;
  totalDevices: number;
}

interface MobileAppConnectorSectionProps {
  onSettingsSaved?: () => Promise<void>;
}

export function MobileAppConnectorSection({ onSettingsSaved }: MobileAppConnectorSectionProps) {
  const [summary, setSummary] = useState<MobileSummaryResponse | null>(null);
  const [config, setConfig] = useState<MobileAppConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  // New Mobile API Key form
  const [keyName, setKeyName] = useState('');
  const [keyPlatform, setKeyPlatform] = useState<MobileAppPlatform>('flutter');
  const [creatingKey, setCreatingKey] = useState(false);
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<{
    apiKey: string;
    name: string;
  } | null>(null);
  const [pendingRevokeKey, setPendingRevokeKey] = useState<{ id: string; name: string } | null>(null);
  const [revokingKey, setRevokingKey] = useState(false);
  const [revokeError, setRevokeError] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadSummary = async () => {
    try {
      const res = await apiFetch<MobileSummaryResponse>('/api/admin/mobile/summary', {
        auth: 'admin',
      });
      setSummary(res);
      setConfig(res.mobileConfig);
      setError('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSummary().catch(() => {});
  }, []);

  const copyText = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      setFeedback('Could not copy automatically — please copy from the field.');
    }
  };

  const handleSaveMobileConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!config) return;
    setSaving(true);
    setFeedback('');
    setError('');
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        auth: 'admin',
        body: JSON.stringify({ mobileApp: config }),
      });
      await loadSummary();
      if (onSettingsSaved) await onSettingsSaved();
      setFeedback('Mobile app backend configuration saved.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyName.trim()) return;
    setCreatingKey(true);
    setError('');
    setFeedback('');
    try {
      const res = await apiFetch<{ apiKey: string; key: PublicMobileAppClientKey }>(
        '/api/admin/mobile/keys',
        {
          method: 'POST',
          auth: 'admin',
          body: JSON.stringify({ name: keyName.trim(), platform: keyPlatform }),
        },
      );
      setNewlyCreatedKey({ apiKey: res.apiKey, name: res.key.name });
      setKeyName('');
      await loadSummary();
      setFeedback(`Generated mobile API key for "${res.key.name}". Copy it now — it is stored hashed.`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCreatingKey(false);
    }
  };

  const executeRevokeKey = async () => {
    if (!pendingRevokeKey) return;
    setRevokingKey(true);
    setRevokeError('');
    setError('');
    setFeedback('');
    try {
      await apiFetch(`/api/admin/mobile/keys/${encodeURIComponent(pendingRevokeKey.id)}`, {
        method: 'DELETE',
        auth: 'admin',
      });
      const revokedName = pendingRevokeKey.name;
      setPendingRevokeKey(null);
      await loadSummary();
      setFeedback(`Revoked mobile key "${revokedName}".`);
    } catch (err) {
      setRevokeError((err as Error).message);
    } finally {
      setRevokingKey(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-[#141414] border border-white/10 p-5 rounded-sm text-xs text-neutral-400">
        Loading Mobile App Backend Connector...
      </div>
    );
  }

  if (!summary || !config) {
    return null;
  }

  const sdkSnippet = JSON.stringify(
    {
      brand: 'Brelvano',
      apiBaseUrl: summary.apiBaseUrl,
      apiVersion: 'v1',
      authProvider: summary.authProvider || 'mongodb',
      cloudinaryConfigured: summary.cloudinaryConfigured,
      deepLinkScheme: config.deepLinkScheme,
      androidPackageName: config.androidPackageName,
      iosBundleId: config.iosBundleId,
      endpoints: {
        config: '/api/v1/mobile/config',
        bootstrap: '/api/v1/mobile/bootstrap',
        products: '/api/v1/mobile/products',
        login: '/api/v1/mobile/auth/login',
        register: '/api/v1/mobile/auth/register',
        refresh: '/api/v1/mobile/auth/refresh',
        orders: '/api/orders',
        myOrders: '/api/v1/mobile/orders',
        receipt: '/api/v1/mobile/orders/{orderNumber}/receipt?format=html',
        registerDevice: '/api/v1/mobile/devices/register',
        openApiSpec: '/api/v1/mobile/openapi.json',
      },
    },
    null,
    2,
  );

  return (
    <div className="bg-[#141414] border border-white/10 p-6 rounded-sm space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h3 className="font-display text-base font-semibold text-white flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-[#D4AF37]" />
            <span>Mobile App Backend Connector (Android · iOS · Flutter · React Native)</span>
          </h3>
          <p className="text-xs text-neutral-400 mt-1">
            Connect any mobile app directly to this same Brelvano backend, live inventory, MongoDB auth &amp; customer sessions, push device registry, and downloadable virtual receipts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => copyText('sdk-config', sdkSnippet)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm transition-colors"
          >
            {copiedId === 'sdk-config' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedId === 'sdk-config' ? 'Copied SDK Config' : 'Copy Mobile SDK JSON'}</span>
          </button>
          <a
            href="/api/v1/mobile/openapi.json"
            download="brelvano-mobile-openapi.json"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0B0B0B] hover:border-[#D4AF37] text-neutral-200 border border-white/15 text-xs font-medium rounded-sm transition-colors"
          >
            <span>Download OpenAPI Spec</span>
          </a>
        </div>
      </div>

      {feedback && (
        <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs rounded-sm">
          {feedback}
        </div>
      )}
      {error && (
        <div className="p-3 bg-red-500/10 border border-red-500/30 text-red-300 text-xs rounded-sm">
          {error}
        </div>
      )}

      {/* Live Shared Endpoints Overview */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div className="bg-[#0B0B0B] border border-white/10 p-3 rounded-sm">
          <p className="text-neutral-400">Shared API Base URL</p>
          <div className="flex items-center justify-between gap-2 mt-1">
            <p className="font-mono text-[#D4AF37] truncate">{summary.apiBaseUrl}</p>
            <button
              type="button"
              aria-label="Copy API Base URL"
              onClick={() => copyText('base-url', summary.apiBaseUrl)}
              className="text-neutral-400 hover:text-white shrink-0"
            >
              {copiedId === 'base-url' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
        <div className="bg-[#0B0B0B] border border-white/10 p-3 rounded-sm">
          <p className="text-neutral-400">Mobile Handshake Endpoint</p>
          <div className="flex items-center justify-between gap-2 mt-1">
            <p className="font-mono text-neutral-200 truncate">/api/v1/mobile/config</p>
            <button
              type="button"
              aria-label="Copy Handshake URL"
              onClick={() => copyText('cfg-url', summary.configEndpointUrl)}
              className="text-neutral-400 hover:text-white shrink-0"
            >
              {copiedId === 'cfg-url' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
        <div className="bg-[#0B0B0B] border border-white/10 p-3 rounded-sm">
          <p className="text-neutral-400">Shared Auth &amp; Push Devices</p>
          <p className="font-mono text-emerald-400 mt-1 truncate">
            {summary.authProvider?.toUpperCase() || 'MONGODB'} Auth · {summary.totalDevices} devices
          </p>
        </div>
      </div>

      {/* App Identity, Deep Links & Version Control Form */}
      <form onSubmit={handleSaveMobileConfig} className="space-y-4 pt-2 border-t border-white/10">
        <div className="flex flex-wrap gap-5 text-xs text-neutral-200">
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={config.enabled}
              onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
              className="accent-[#D4AF37]"
            />
            <span>
              Enable Mobile API (<code className="font-mono text-[#D4AF37]">/api/v1/mobile/*</code>)
            </span>
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={config.requireApiKey}
              onChange={(e) => setConfig({ ...config, requireApiKey: e.target.checked })}
              className="accent-[#D4AF37]"
            />
            <span>
              Require <code className="font-mono text-[#D4AF37]">X-Mobile-Api-Key</code> Header
            </span>
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={config.forceUpdate}
              onChange={(e) => setConfig({ ...config, forceUpdate: e.target.checked })}
              className="accent-[#D4AF37]"
            />
            <span>Force App Update Below Latest</span>
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={config.maintenanceMode}
              onChange={(e) => setConfig({ ...config, maintenanceMode: e.target.checked })}
              className="accent-[#D4AF37]"
            />
            <span>Mobile Maintenance Mode</span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label htmlFor="mob-android-pkg" className="block text-neutral-400 mb-1">
              Android Package Name
            </label>
            <input
              id="mob-android-pkg"
              type="text"
              value={config.androidPackageName}
              onChange={(e) => setConfig({ ...config, androidPackageName: e.target.value })}
              placeholder="com.brelvano.app"
              className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 font-mono text-white rounded-sm"
            />
          </div>
          <div>
            <label htmlFor="mob-ios-bundle" className="block text-neutral-400 mb-1">
              iOS Bundle ID
            </label>
            <input
              id="mob-ios-bundle"
              type="text"
              value={config.iosBundleId}
              onChange={(e) => setConfig({ ...config, iosBundleId: e.target.value })}
              placeholder="com.brelvano.app"
              className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 font-mono text-white rounded-sm"
            />
          </div>
          <div>
            <label htmlFor="mob-scheme" className="block text-neutral-400 mb-1">
              Deep Link Scheme
            </label>
            <input
              id="mob-scheme"
              type="text"
              value={config.deepLinkScheme}
              onChange={(e) => setConfig({ ...config, deepLinkScheme: e.target.value })}
              placeholder="brelvano"
              className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 font-mono text-white rounded-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="mob-min-ver" className="block text-neutral-400 mb-1">
                Min Version
              </label>
              <input
                id="mob-min-ver"
                type="text"
                value={config.minSupportedVersion}
                onChange={(e) => setConfig({ ...config, minSupportedVersion: e.target.value })}
                placeholder="1.0.0"
                className="w-full bg-[#0B0B0B] border border-white/15 px-2.5 py-2 font-mono text-white rounded-sm"
              />
            </div>
            <div>
              <label htmlFor="mob-latest-ver" className="block text-neutral-400 mb-1">
                Latest
              </label>
              <input
                id="mob-latest-ver"
                type="text"
                value={config.latestVersion}
                onChange={(e) => setConfig({ ...config, latestVersion: e.target.value })}
                placeholder="1.0.0"
                className="w-full bg-[#0B0B0B] border border-white/15 px-2.5 py-2 font-mono text-white rounded-sm"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div>
            <label htmlFor="mob-android-sha" className="block text-neutral-400 mb-1">
              Android SHA-256 Cert Fingerprint (Android App Links)
            </label>
            <input
              id="mob-android-sha"
              type="text"
              value={config.androidSha256Fingerprint}
              onChange={(e) => setConfig({ ...config, androidSha256Fingerprint: e.target.value })}
              placeholder="AA:BB:CC:... (32 hex pairs)"
              className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 font-mono text-white rounded-sm"
            />
          </div>
          <div>
            <label htmlFor="mob-ios-team" className="block text-neutral-400 mb-1">
              Apple Team ID (iOS Universal Links)
            </label>
            <input
              id="mob-ios-team"
              type="text"
              value={config.iosTeamId}
              onChange={(e) => setConfig({ ...config, iosTeamId: e.target.value })}
              placeholder="ABCDE12345"
              className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 font-mono text-white rounded-sm"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="px-5 py-2 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm disabled:opacity-50"
        >
          {saving ? 'Saving Mobile Config...' : 'Save Mobile App Settings'}
        </button>
      </form>

      {/* Mobile Client API Keys */}
      <div className="pt-4 border-t border-white/10 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-display text-sm font-semibold text-white flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#D4AF37]" />
            <span>Mobile Client API Keys</span>
          </h4>
          <span className="text-[11px] text-neutral-400">
            Stored as SHA-256 hashes only · Send via <code className="text-[#D4AF37]">X-Mobile-Api-Key</code>
          </span>
        </div>

        <form onSubmit={handleCreateKey} className="flex flex-wrap items-center gap-2 text-xs">
          <label htmlFor="mob-key-name" className="sr-only">
            Mobile app client name
          </label>
          <input
            id="mob-key-name"
            type="text"
            required
            minLength={2}
            maxLength={80}
            value={keyName}
            onChange={(e) => setKeyName(e.target.value)}
            placeholder="e.g. Brelvano Flutter Production"
            className="flex-1 min-w-[200px] bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
          />
          <label htmlFor="mob-key-platform" className="sr-only">
            Mobile platform
          </label>
          <select
            id="mob-key-platform"
            value={keyPlatform}
            onChange={(e) => setKeyPlatform(e.target.value as MobileAppPlatform)}
            className="bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
          >
            <option value="flutter">Flutter</option>
            <option value="android">Android (Kotlin)</option>
            <option value="ios">iOS (Swift)</option>
            <option value="react-native">React Native</option>
            <option value="web-hybrid">Capacitor / WebView</option>
          </select>
          <button
            type="submit"
            disabled={creatingKey}
            className="px-4 py-2 bg-[#1C1C1C] hover:bg-[#D4AF37] hover:text-[#0B0B0B] text-white border border-white/15 font-medium rounded-sm transition-colors disabled:opacity-50"
          >
            {creatingKey ? 'Generating...' : 'Generate Mobile Key'}
          </button>
        </form>

        {newlyCreatedKey && (
          <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/40 rounded-sm text-xs space-y-1.5">
            <p className="text-emerald-300 font-semibold">
              New API Key for &ldquo;{newlyCreatedKey.name}&rdquo; — Copy now (shown only once):
            </p>
            <div className="flex items-center justify-between gap-2 bg-[#0B0B0B] border border-emerald-500/30 px-3 py-2 rounded-sm">
              <code className="font-mono text-white break-all">{newlyCreatedKey.apiKey}</code>
              <button
                type="button"
                onClick={() => copyText('new-key', newlyCreatedKey.apiKey)}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-500 text-[#0B0B0B] font-semibold rounded-sm shrink-0"
              >
                {copiedId === 'new-key' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === 'new-key' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-neutral-500 border-b border-white/10">
              <tr>
                <th className="py-2 pr-3">Client Name</th>
                <th className="py-2 pr-3">Platform</th>
                <th className="py-2 pr-3">Key Prefix</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Last Used</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {summary.apiKeys.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-3 text-neutral-500">
                    No mobile API keys created yet. Your mobile app can connect immediately or you can generate a scoped key above.
                  </td>
                </tr>
              ) : (
                summary.apiKeys.map((k) => (
                  <tr key={k.id}>
                    <td className="py-2 pr-3 text-white font-medium">{k.name}</td>
                    <td className="py-2 pr-3 text-[#C5A059] uppercase font-mono text-[11px]">{k.platform}</td>
                    <td className="py-2 pr-3 font-mono text-neutral-300">{k.keyPrefix}•••</td>
                    <td className={`py-2 pr-3 font-mono ${k.active ? 'text-emerald-400' : 'text-neutral-500'}`}>
                      {k.active ? 'Active' : 'Revoked'}
                    </td>
                    <td className="py-2 pr-3 text-neutral-400">
                      {k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString() : 'Never'}
                    </td>
                    <td className="py-2 text-right">
                      {k.active && (
                        <button
                          type="button"
                          onClick={() => {
                            setRevokeError('');
                            setPendingRevokeKey({ id: k.id, name: k.name });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-red-500/10 hover:bg-red-500/20 text-red-300 border border-red-500/30 rounded-sm"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Revoke</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDeleteModal
        open={Boolean(pendingRevokeKey)}
        title="Revoke Mobile API Key"
        itemName={pendingRevokeKey?.name || ''}
        description="Mobile apps using this API key will immediately lose authenticated API access until a new key is configured."
        confirmLabel="Confirm Revoke"
        deleting={revokingKey}
        errorMsg={revokeError}
        onCancel={() => {
          if (!revokingKey) {
            setPendingRevokeKey(null);
            setRevokeError('');
          }
        }}
        onConfirm={executeRevokeKey}
      />
    </div>
  );
}
