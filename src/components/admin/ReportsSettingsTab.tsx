import { useEffect, useState } from 'react';
import { Download, Mail, Send, Shield } from 'lucide-react';
import { apiFetch, downloadAdminReport } from '../../lib/api';
import { MobileAppConnectorSection } from './MobileAppConnectorSection';
import { SystemHealthPanel } from './SystemHealthPanel';
import type {
  AdminActivityLog,
  AdminRole,
  IntegrationStatus,
  LoginHistoryEntry,
  NotificationRecord,
  PaymentMethod,
  PublicAdminUser,
  StoreSettings,
} from '../../shared/types';

const REPORT_TYPES = [
  { id: 'sales', label: 'Sales Report', desc: 'Complete itemized order and revenue ledger' },
  { id: 'revenue', label: 'Revenue Summary', desc: 'Subtotal, coupons, shipping, and net BDT totals' },
  { id: 'orders', label: 'Orders Log', desc: 'Order statuses, couriers, zones, and payment states' },
  { id: 'customers', label: 'Customer Directory', desc: 'Customer groups, order counts, and lifetime value' },
  { id: 'products', label: 'Product Catalog', desc: 'SKUs, pricing, stock sums, and ratings' },
  { id: 'traffic', label: 'Traffic Sources', desc: 'All 11 platforms with funnel & conversion rates' },
  { id: 'campaigns', label: 'Marketing Campaigns', desc: 'UTM campaign visitors, orders, and revenue' },
  { id: 'color-analytics', label: 'Product Color Analytics', desc: 'Color-wise views, selections, wishlists, sales & stock' },
  { id: 'size-analytics', label: 'Product Size Analytics', desc: 'Size-wise views, selections, wishlists, sales & stock' },
  { id: 'inventory', label: 'Inventory Valuation', desc: 'Variant-level SKU stock counts' },
  { id: 'conversion', label: 'Conversion Rates', desc: 'Channel-by-channel visitor-to-order conversion ratios' },
];

interface ReportsSettingsTabProps {
  initialSection?: 'reports' | 'settings';
  onRefreshStorefront: () => Promise<void>;
}

export function ReportsSettingsTab({
  initialSection = 'reports',
  onRefreshStorefront,
}: ReportsSettingsTabProps) {
  const [section, setSection] = useState<'reports' | 'settings'>(initialSection);
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  const [integrations, setIntegrations] = useState<IntegrationStatus | null>(null);
  const [team, setTeam] = useState<PublicAdminUser[]>([]);
  const [logs, setLogs] = useState<AdminActivityLog[]>([]);
  const [loginHistory, setLoginHistory] = useState<LoginHistoryEntry[]>([]);
  const [emailLogs, setEmailLogs] = useState<NotificationRecord[]>([]);
  const [testRecipient, setTestRecipient] = useState('');
  const [sendingTestEmail, setSendingTestEmail] = useState(false);
  const [testEmailResult, setTestEmailResult] = useState<{
    status: 'Dispatched' | 'Failed' | 'Logged';
    messageId?: string;
    error?: string;
    recipient: string;
  } | null>(null);
  const [feedback, setFeedback] = useState('');

  // New team member
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<AdminRole>('Product Manager');
  const [newPass, setNewPass] = useState('');

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  const loadSettings = () =>
    apiFetch<{
      settings: StoreSettings;
      integrations: IntegrationStatus;
      team: PublicAdminUser[];
      activityLogs: AdminActivityLog[];
      loginHistory: LoginHistoryEntry[];
      emailLogs?: NotificationRecord[];
    }>('/api/admin/settings', { auth: 'admin' }).then((res) => {
      setSettings(res.settings);
      setIntegrations(res.integrations);
      setTeam(res.team);
      setLogs(res.activityLogs);
      setLoginHistory(res.loginHistory);
      setEmailLogs(res.emailLogs || []);
      setTestRecipient((prev) => prev || res.settings.storeEmail);
    });

  useEffect(() => {
    loadSettings().catch(() => {});
  }, []);

  const handleExport = async (type: string, format: 'csv' | 'excel') => {
    try {
      await downloadAdminReport(type, format);
      setFeedback(`Downloaded ${type} (${format.toUpperCase()}).`);
    } catch (err) {
      setFeedback((err as Error).message);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setFeedback('');
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        auth: 'admin',
        body: JSON.stringify(settings),
      });
      await Promise.all([loadSettings(), onRefreshStorefront()]);
      setFeedback('Store, shipping, payment, and pixel settings saved.');
    } catch (err) {
      setFeedback((err as Error).message);
    }
  };

  const handleAddTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback('');
    try {
      await apiFetch('/api/admin/team', {
        method: 'POST',
        auth: 'admin',
        body: JSON.stringify({ name: newName, email: newEmail, role: newRole, password: newPass }),
      });
      setNewName('');
      setNewEmail('');
      setNewPass('');
      setFeedback(`Added ${newRole} account.`);
      await loadSettings();
    } catch (err) {
      setFeedback((err as Error).message);
    }
  };

  const handleSendTestEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingTestEmail(true);
    setTestEmailResult(null);
    setFeedback('');
    try {
      const res = await apiFetch<{
        result: {
          status: 'Dispatched' | 'Failed' | 'Logged';
          messageId?: string;
          error?: string;
          recipient: string;
        };
      }>('/api/admin/email/test', {
        method: 'POST',
        auth: 'admin',
        body: JSON.stringify({ recipient: testRecipient.trim() }),
      });
      setTestEmailResult(res.result);
      await loadSettings();
    } catch (err) {
      setFeedback((err as Error).message);
    } finally {
      setSendingTestEmail(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSection('reports')}
            className={`px-4 py-2 text-xs font-medium rounded-sm ${
              section === 'reports'
                ? 'bg-[#D4AF37] text-[#0B0B0B] font-semibold'
                : 'bg-[#141414] text-neutral-300 border border-white/10'
            }`}
          >
            Reports &amp; Exports (CSV / Excel)
          </button>
          <button
            type="button"
            onClick={() => setSection('settings')}
            className={`px-4 py-2 text-xs font-medium rounded-sm ${
              section === 'settings'
                ? 'bg-[#D4AF37] text-[#0B0B0B] font-semibold'
                : 'bg-[#141414] text-neutral-300 border border-white/10'
            }`}
          >
            Settings, Shipping, Pixels &amp; RBAC
          </button>
        </div>
        {feedback && <span className="text-xs text-[#D4AF37]">{feedback}</span>}
      </div>

      {section === 'reports' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {REPORT_TYPES.map((rep) => (
            <div
              key={rep.id}
              className="bg-[#141414] border border-white/10 p-5 rounded-sm flex flex-col justify-between gap-4"
            >
              <div>
                <h3 className="font-display text-sm font-semibold text-white">{rep.label}</h3>
                <p className="text-xs text-neutral-400 mt-1">{rep.desc}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleExport(rep.id, 'csv')}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 bg-[#0B0B0B] hover:bg-[#D4AF37] text-white hover:text-[#0B0B0B] border border-white/15 text-xs font-medium rounded-sm transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExport(rep.id, 'excel')}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 bg-[#1C1C1C] hover:bg-[#D4AF37] text-white hover:text-[#0B0B0B] border border-white/15 text-xs font-medium rounded-sm transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Excel (.xls)</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        settings && (
          <div className="space-y-8">
            {/* Phase 5: Real Backend Database & System Health Verification Panel */}
            <SystemHealthPanel />

            {/* Live Integration Status Matrix */}
            {integrations && (
              <div className="bg-[#141414] border border-white/10 p-5 rounded-sm">
                <h3 className="font-display text-sm font-semibold text-white mb-4">
                  Live Infrastructure &amp; Gateway Connection Status
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  {[
                    [
                      'Authentication & Sessions',
                      integrations.sessionSecretConfigured
                        ? 'MongoDB Auth (Signed Cookie)'
                        : 'MongoDB Auth (Dev Secret)',
                      true,
                    ],
                    [
                      'Cloudinary Media Storage',
                      integrations.cloudinaryConfigured
                        ? `Connected (${integrations.cloudinaryCloudName})`
                        : 'Local Fallback / Env Pending',
                      integrations.cloudinaryConfigured,
                    ],
                    ['Server Store', integrations.mongodbConnected ? 'MongoDB Connected' : 'Local Persistent Store', integrations.mongodbConnected],
                    ['bKash API', integrations.bkashConfigured ? 'Configured (env)' : 'Env Keys Pending', integrations.bkashConfigured],
                    ['Nagad API', integrations.nagadConfigured ? 'Configured (env)' : 'Env Keys Pending', integrations.nagadConfigured],
                    ['Resend Email API', integrations.resendConfigured ? 'Connected (env)' : 'Env Key Pending', integrations.resendConfigured],
                    ['SMS Gateway', integrations.smsConfigured ? 'Configured (env)' : 'Env Keys Pending', integrations.smsConfigured],
                    ['GA4 Tag', integrations.ga4Configured ? 'Active' : 'Not Configured', integrations.ga4Configured],
                    ['Meta / TikTok Pixel', integrations.metaPixelConfigured || integrations.tiktokPixelConfigured ? 'Active' : 'Not Configured', integrations.metaPixelConfigured || integrations.tiktokPixelConfigured],
                    [
                      'Mobile App API (v1)',
                      integrations.mobileApiEnabled !== false
                        ? `Ready (${integrations.mobileApiKeysCount || 0} keys · ${integrations.mobileDevicesCount || 0} devices)`
                        : 'Paused',
                      integrations.mobileApiEnabled !== false,
                    ],
                  ].map(([name, status, ok]) => (
                    <div key={name as string} className="bg-[#0B0B0B] border border-white/10 p-3 rounded-sm">
                      <p className="text-neutral-400">{name as string}</p>
                      <p className={`mt-1 font-mono ${ok ? 'text-emerald-400' : 'text-amber-400'}`}>
                        {status as string}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Resend Transactional Email API & Delivery Log */}
            {integrations && (
              <div className="bg-[#141414] border border-white/10 p-5 rounded-sm space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-white flex items-center gap-2">
                      <Mail className="w-4 h-4 text-[#D4AF37]" />
                      <span>Resend Transactional Email &amp; Delivery Log</span>
                    </h3>
                    <p className="text-xs text-neutral-400 mt-1">
                      Sender: <span className="font-mono text-neutral-200">{integrations.resendFromEmail}</span> · Active Flows: Registration, Order Confirmation, Password Reset, Status Updates, Admin Alerts
                    </p>
                  </div>
                  <form onSubmit={handleSendTestEmail} className="flex flex-wrap items-center gap-2">
                    <label htmlFor="resend-test-email" className="sr-only">
                      Test recipient email
                    </label>
                    <input
                      id="resend-test-email"
                      type="email"
                      required
                      value={testRecipient}
                      onChange={(e) => setTestRecipient(e.target.value)}
                      placeholder="recipient@domain.com"
                      className="bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-1.5 text-xs text-white rounded-sm w-56"
                    />
                    <button
                      type="submit"
                      disabled={sendingTestEmail}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{sendingTestEmail ? 'Sending...' : 'Send Test Email'}</span>
                    </button>
                  </form>
                </div>

                {testEmailResult && (
                  <div
                    className={`p-3 rounded-sm text-xs border ${
                      testEmailResult.status === 'Dispatched'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                        : testEmailResult.status === 'Failed'
                          ? 'bg-red-500/10 border-red-500/30 text-red-300'
                          : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                    }`}
                  >
                    <strong>{testEmailResult.status}</strong> → {testEmailResult.recipient}
                    {testEmailResult.messageId ? ` (Resend ID: ${testEmailResult.messageId})` : ''}
                    {testEmailResult.error ? ` — ${testEmailResult.error}` : ''}
                  </div>
                )}

                <div className="overflow-x-auto border-t border-white/10 pt-3">
                  <table className="w-full text-left text-xs">
                    <thead className="text-neutral-500 border-b border-white/10">
                      <tr>
                        <th className="py-2 pr-3">Time</th>
                        <th className="py-2 pr-3">Category</th>
                        <th className="py-2 pr-3">Recipient</th>
                        <th className="py-2 pr-3">Subject</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2">Resend ID / Detail</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10">
                      {emailLogs.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-3 text-neutral-500">
                            No transactional email dispatches recorded yet.
                          </td>
                        </tr>
                      ) : (
                        emailLogs.slice(0, 12).map((log) => (
                          <tr key={log.id}>
                            <td className="py-2 pr-3 text-neutral-400 whitespace-nowrap font-mono">
                              {new Date(log.createdAt).toLocaleTimeString()}
                            </td>
                            <td className="py-2 pr-3 text-[#C5A059] whitespace-nowrap">{log.category}</td>
                            <td className="py-2 pr-3 text-white font-mono">{log.recipient}</td>
                            <td className="py-2 pr-3 text-neutral-300 max-w-xs truncate">{log.subject}</td>
                            <td
                              className={`py-2 pr-3 font-mono font-semibold whitespace-nowrap ${
                                log.status === 'Dispatched'
                                  ? 'text-emerald-400'
                                  : log.status === 'Failed'
                                    ? 'text-red-400'
                                    : 'text-amber-400'
                              }`}
                            >
                              {log.status}
                            </td>
                            <td className="py-2 text-neutral-400 font-mono text-[11px] max-w-xs truncate">
                              {log.messageId || log.error || '—'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Editable Store, Shipping, Payment & Pixel Settings */}
            <form
              onSubmit={handleSaveSettings}
              className="bg-[#141414] border border-white/10 p-6 rounded-sm space-y-6"
            >
              <h3 className="font-display text-base font-semibold text-white">
                Store Profile, Bangladesh Delivery Charges &amp; Marketing Pixels
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="block text-neutral-400 mb-1">Official Email</label>
                  <input
                    type="email"
                    value={settings.storeEmail}
                    onChange={(e) => setSettings({ ...settings, storeEmail: e.target.value })}
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                  />
                </div>
                <div>
                  <label className="block text-neutral-400 mb-1">Official Phone / WhatsApp</label>
                  <input
                    type="text"
                    value={settings.storePhone}
                    onChange={(e) => setSettings({ ...settings, storePhone: e.target.value })}
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                  />
                </div>
                <div>
                  <label className="block text-neutral-400 mb-1">Store Address</label>
                  <input
                    type="text"
                    value={settings.storeAddress}
                    onChange={(e) => setSettings({ ...settings, storeAddress: e.target.value })}
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                  />
                </div>
                <div>
                  <label className="block text-neutral-400 mb-1">Announcement Bar Text</label>
                  <input
                    type="text"
                    value={settings.announcementBar}
                    onChange={(e) => setSettings({ ...settings, announcementBar: e.target.value })}
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                  />
                  <p className="text-[11px] text-neutral-500 mt-1">
                    Full styling, promo codes, scheduling &amp; versioning are in Announcement Bar Management.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs pt-2 border-t border-white/10">
                <div>
                  <label className="block text-neutral-400 mb-1">Inside Dhaka Charge (BDT)</label>
                  <input
                    type="number"
                    min={0}
                    value={settings.insideDhakaCharge}
                    onChange={(e) =>
                      setSettings({ ...settings, insideDhakaCharge: Number(e.target.value) })
                    }
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 font-mono text-white rounded-sm"
                  />
                </div>
                <div>
                  <label className="block text-neutral-400 mb-1">Outside Dhaka Charge (BDT)</label>
                  <input
                    type="number"
                    min={0}
                    value={settings.outsideDhakaCharge}
                    onChange={(e) =>
                      setSettings({ ...settings, outsideDhakaCharge: Number(e.target.value) })
                    }
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 font-mono text-white rounded-sm"
                  />
                </div>
                <div>
                  <label className="block text-neutral-400 mb-1">
                    Free Shipping Over (BDT) <span className="text-neutral-500">(0 = Always add delivery)</span>
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={settings.freeShippingThreshold}
                    onChange={(e) =>
                      setSettings({ ...settings, freeShippingThreshold: Number(e.target.value) })
                    }
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 font-mono text-white rounded-sm"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-white/10">
                <p className="text-xs text-neutral-400 mb-2.5">Enabled Payment Methods</p>
                <div className="flex flex-wrap gap-4 text-xs text-neutral-200">
                  {(['Cash on Delivery', 'bKash', 'Nagad', 'Card'] as PaymentMethod[]).map((m) => (
                    <label key={m} className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={Boolean(settings.enabledPayments[m])}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            enabledPayments: { ...settings.enabledPayments, [m]: e.target.checked },
                          })
                        }
                        className="accent-[#D4AF37]"
                      />
                      <span>{m}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs pt-2 border-t border-white/10">
                <div>
                  <label className="block text-neutral-400 mb-1">GA4 Measurement ID</label>
                  <input
                    type="text"
                    placeholder="G-XXXXXXXXXX"
                    value={settings.analyticsConfig.ga4MeasurementId}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        analyticsConfig: { ...settings.analyticsConfig, ga4MeasurementId: e.target.value },
                      })
                    }
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 font-mono text-white rounded-sm"
                  />
                </div>
                <div>
                  <label className="block text-neutral-400 mb-1">Meta Pixel ID</label>
                  <input
                    type="text"
                    placeholder="123456789012345"
                    value={settings.analyticsConfig.metaPixelId}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        analyticsConfig: { ...settings.analyticsConfig, metaPixelId: e.target.value },
                      })
                    }
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 font-mono text-white rounded-sm"
                  />
                </div>
                <div>
                  <label className="block text-neutral-400 mb-1">TikTok Pixel ID</label>
                  <input
                    type="text"
                    placeholder="CXXXXXXXXXXXXX"
                    value={settings.analyticsConfig.tiktokPixelId}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        analyticsConfig: { ...settings.analyticsConfig, tiktokPixelId: e.target.value },
                      })
                    }
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 font-mono text-white rounded-sm"
                  />
                </div>
                <div>
                  <label className="block text-neutral-400 mb-1">Google Search Console Code</label>
                  <input
                    type="text"
                    placeholder="Verification token"
                    value={settings.analyticsConfig.gscVerificationCode}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        analyticsConfig: { ...settings.analyticsConfig, gscVerificationCode: e.target.value },
                      })
                    }
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 font-mono text-white rounded-sm"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="px-6 py-2.5 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm"
              >
                Save Settings
              </button>
            </form>

            {/* Mobile App Backend Connector (Android / iOS / Flutter / React Native) */}
            <MobileAppConnectorSection
              onSettingsSaved={async () => {
                await Promise.all([loadSettings(), onRefreshStorefront()]);
              }}
            />

            {/* RBAC Team & Security Audit Logs */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-6 bg-[#141414] border border-white/10 p-5 rounded-sm space-y-4">
                <h3 className="font-display text-sm font-semibold text-white flex items-center gap-2">
                  <Shield className="w-4 h-4 text-[#D4AF37]" />
                  <span>Admin Team &amp; RBAC Roles</span>
                </h3>
                <div className="divide-y divide-white/10 text-xs">
                  {team.map((m) => (
                    <div key={m.id} className="py-2.5 flex items-center justify-between">
                      <div>
                        <p className="text-white font-medium">{m.name}</p>
                        <p className="text-neutral-500">{m.email}</p>
                      </div>
                      <span className="font-mono text-[#D4AF37]">{m.role}</span>
                    </div>
                  ))}
                </div>

                <form onSubmit={handleAddTeam} className="pt-3 border-t border-white/10 space-y-2.5 text-xs">
                  <p className="text-neutral-400 font-medium">Add Role Account (Super Admin Only)</p>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      required
                      placeholder="Full Name"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      className="bg-[#0B0B0B] border border-white/15 px-2.5 py-2 text-white rounded-sm"
                    />
                    <input
                      type="email"
                      required
                      placeholder="Email"
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      className="bg-[#0B0B0B] border border-white/15 px-2.5 py-2 text-white rounded-sm"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={newRole}
                      onChange={(e) => setNewRole(e.target.value as AdminRole)}
                      className="bg-[#0B0B0B] border border-white/15 px-2.5 py-2 text-white rounded-sm"
                    >
                      <option value="Admin">Admin</option>
                      <option value="Product Manager">Product Manager</option>
                      <option value="Order Manager">Order Manager</option>
                      <option value="Marketing Manager">Marketing Manager</option>
                      <option value="Customer Support">Customer Support</option>
                    </select>
                    <input
                      type="password"
                      required
                      minLength={8}
                      placeholder="Password (min 8)"
                      value={newPass}
                      onChange={(e) => setNewPass(e.target.value)}
                      className="bg-[#0B0B0B] border border-white/15 px-2.5 py-2 text-white rounded-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-[#1C1C1C] hover:bg-[#D4AF37] hover:text-[#0B0B0B] text-white border border-white/15 rounded-sm font-medium"
                  >
                    Add Team Member
                  </button>
                </form>
              </div>

              <div className="lg:col-span-6 bg-[#141414] border border-white/10 p-5 rounded-sm space-y-4">
                <h3 className="font-display text-sm font-semibold text-white">
                  Admin Activity &amp; Login Audit Log
                </h3>
                <div className="divide-y divide-white/10 text-xs max-h-56 overflow-y-auto">
                  {logs.slice(0, 12).map((l) => (
                    <div key={l.id} className="py-2 flex justify-between gap-2">
                      <span className="text-neutral-200 truncate">
                        <span className="font-mono text-[#D4AF37]">{l.action}</span> · {l.target}
                      </span>
                      <span className="text-neutral-500 shrink-0">
                        {new Date(l.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
                {loginHistory.length > 0 && (
                  <div className="pt-3 border-t border-white/10 text-[11px] text-neutral-400">
                    <p className="mb-1.5 text-neutral-300 font-medium">Recent Admin Logins</p>
                    {loginHistory.slice(0, 4).map((lh) => (
                      <p key={lh.id}>
                        {lh.email} ({lh.role}) — {lh.success ? 'Success' : 'Failed'} ·{' '}
                        {new Date(lh.timestamp).toLocaleString()}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )
      )}
    </div>
  );
}
