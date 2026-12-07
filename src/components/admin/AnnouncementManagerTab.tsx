import { useEffect, useState } from 'react';
import { Eye, Megaphone, Save, Sparkles, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { sanitizeHexColor } from '../../shared/commerce';
import type { AnnouncementBanner } from '../../shared/types';

interface AnnouncementManagerTabProps {
  onRefreshStorefront: () => Promise<void>;
}

function toDatetimeLocal(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const offset = d.getTimezoneOffset();
  const local = new Date(d.getTime() - offset * 60_000);
  return local.toISOString().slice(0, 16);
}

export function AnnouncementManagerTab({ onRefreshStorefront }: AnnouncementManagerTabProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const [version, setVersion] = useState(1);
  const [announcementId, setAnnouncementId] = useState('ann-v1');
  const [enabled, setEnabled] = useState(true);
  const [text, setText] = useState('');
  const [promoMessage, setPromoMessage] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [insideDhakaCharge, setInsideDhakaCharge] = useState(80);
  const [outsideDhakaCharge, setOutsideDhakaCharge] = useState(150);
  const [freeShippingThreshold, setFreeShippingThreshold] = useState(0);
  const [backgroundColor, setBackgroundColor] = useState('#141414');
  const [textColor, setTextColor] = useState('#C5A059');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [status, setStatus] = useState<'draft' | 'published'>('published');
  const [publishNewVersion, setPublishNewVersion] = useState(true);

  const loadAnnouncement = async () => {
    try {
      const res = await apiFetch<{
        announcement: AnnouncementBanner;
        insideDhakaCharge: number;
        outsideDhakaCharge: number;
        freeShippingThreshold: number;
      }>('/api/admin/announcements', { auth: 'admin' });
      const a = res.announcement;
      setVersion(a.version || 1);
      setAnnouncementId(a.id || 'ann-v1');
      setEnabled(Boolean(a.enabled));
      setText(a.text || '');
      setPromoMessage(a.promoMessage || '');
      setPromoCode(a.promoCode || '');
      setInsideDhakaCharge(res.insideDhakaCharge ?? a.insideDhakaCharge ?? 80);
      setOutsideDhakaCharge(res.outsideDhakaCharge ?? a.outsideDhakaCharge ?? 150);
      setFreeShippingThreshold(res.freeShippingThreshold ?? a.freeShippingThreshold ?? 0);
      setBackgroundColor(sanitizeHexColor(a.backgroundColor, '#141414'));
      setTextColor(sanitizeHexColor(a.textColor, '#C5A059'));
      setStartsAt(toDatetimeLocal(a.startsAt));
      setEndsAt(toDatetimeLocal(a.endsAt));
      setStatus(a.status || 'published');
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnnouncement();
  }, []);

  const submitUpdate = async (targetStatus: 'draft' | 'published', forceNewVersion: boolean) => {
    setSaving(true);
    setFeedback('');
    setErrorMsg('');
    try {
      const res = await apiFetch<{ announcement: AnnouncementBanner }>('/api/admin/announcements', {
        method: 'PUT',
        auth: 'admin',
        body: JSON.stringify({
          enabled,
          text,
          promoMessage,
          promoCode,
          insideDhakaCharge: Number(insideDhakaCharge),
          outsideDhakaCharge: Number(outsideDhakaCharge),
          freeShippingThreshold: Number(freeShippingThreshold),
          backgroundColor: sanitizeHexColor(backgroundColor, '#141414'),
          textColor: sanitizeHexColor(textColor, '#C5A059'),
          startsAt: startsAt ? new Date(startsAt).toISOString() : null,
          endsAt: endsAt ? new Date(endsAt).toISOString() : null,
          status: targetStatus,
          publishNewVersion: targetStatus === 'published' && forceNewVersion,
        }),
      });
      setVersion(res.announcement.version);
      setAnnouncementId(res.announcement.id);
      setStatus(res.announcement.status);
      await onRefreshStorefront();
      setFeedback(
        targetStatus === 'published'
          ? `Announcement bar published (Version v${res.announcement.version}, ${res.announcement.enabled ? 'Enabled' : 'Disabled'}).`
          : 'Announcement saved as Draft (hidden from visitors).',
      );
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <p className="text-xs text-neutral-400">Loading announcement manager...</p>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
        <div>
          <h2 className="font-display text-lg font-semibold text-white flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-[#D4AF37]" />
            <span>Announcement Bar Management</span>
          </h2>
          <p className="text-xs text-neutral-400 mt-0.5">
            Control the dismissible top announcement banner, promo code badge, color styling, schedule, and Bangladesh delivery rate messaging.
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className="font-mono text-neutral-400">
            Version v{version} · {announcementId}
          </span>
          <span
            className={`px-2.5 py-1 uppercase tracking-wider text-[10px] rounded-sm border ${
              status === 'published' && enabled
                ? 'border-emerald-500/30 text-emerald-400 bg-emerald-500/10'
                : 'border-amber-500/30 text-amber-300 bg-amber-500/10'
            }`}
          >
            {status === 'published' ? (enabled ? 'Live' : 'Published · Disabled') : 'Draft'}
          </span>
        </div>
      </div>

      {feedback && (
        <p className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-3.5 py-2 rounded-sm">
          {feedback}
        </p>
      )}
      {errorMsg && (
        <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 px-3.5 py-2 rounded-sm">
          {errorMsg}
        </p>
      )}

      {/* Live Preview Panel */}
      <div className="bg-[#141414] border border-white/10 rounded-sm p-5 space-y-3">
        <div className="flex items-center justify-between text-xs">
          <span className="inline-flex items-center gap-1.5 text-neutral-300 font-medium">
            <Eye className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span>Live Storefront Preview</span>
          </span>
          {!enabled && (
            <span className="text-[11px] text-amber-400">
              Bar is currently disabled globally — visitors will not see it.
            </span>
          )}
        </div>

        <div
          style={{
            backgroundColor: sanitizeHexColor(backgroundColor, '#141414'),
            color: sanitizeHexColor(textColor, '#C5A059'),
          }}
          className="relative border border-white/15 py-2.5 pl-4 pr-11 text-center text-xs tracking-wide rounded-sm"
        >
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
            <span>{text || 'Your announcement headline will appear here...'}</span>
            {promoMessage ? <span className="opacity-85">· {promoMessage}</span> : null}
            {promoCode ? (
              <span className="font-mono text-[11px] font-semibold px-2 py-0.5 border border-current/40 rounded-sm">
                CODE: {promoCode.toUpperCase()}
              </span>
            ) : null}
          </div>
          <span
            aria-hidden="true"
            className="absolute right-3 top-1/2 -translate-y-1/2 opacity-75 inline-flex"
          >
            <X className="w-3.5 h-3.5" />
          </span>
        </div>
      </div>

      {/* Form */}
      <div className="bg-[#141414] border border-white/10 p-6 rounded-sm space-y-5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
          <label className="inline-flex items-center gap-2.5 text-sm font-medium text-white cursor-pointer">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="w-4 h-4 accent-[#D4AF37]"
            />
            <span>Enable Announcement Bar Globally</span>
          </label>

          <label className="inline-flex items-center gap-2 text-xs text-neutral-300 cursor-pointer">
            <input
              type="checkbox"
              checked={publishNewVersion}
              onChange={(e) => setPublishNewVersion(e.target.checked)}
              className="accent-[#D4AF37]"
            />
            <span>Re-display to visitors who dismissed previous announcement</span>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="md:col-span-2">
            <label htmlFor="ann-text" className="block text-neutral-400 mb-1">
              Main Announcement Text
            </label>
            <input
              id="ann-text"
              type="text"
              maxLength={300}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Nationwide courier delivery across Bangladesh · Inside Dhaka ৳80 · Outside Dhaka ৳150"
              className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
            />
          </div>

          <div>
            <label htmlFor="ann-promo-msg" className="block text-neutral-400 mb-1">
              Promo Message (optional)
            </label>
            <input
              id="ann-promo-msg"
              type="text"
              maxLength={240}
              value={promoMessage}
              onChange={(e) => setPromoMessage(e.target.value)}
              placeholder="Complimentary gift packaging on signature watches"
              className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
            />
          </div>

          <div>
            <label htmlFor="ann-promo-code" className="block text-neutral-400 mb-1">
              Promo Code Badge (optional)
            </label>
            <input
              id="ann-promo-code"
              type="text"
              maxLength={40}
              value={promoCode}
              onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
              placeholder="BRELVANO10"
              className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 font-mono text-white rounded-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-white/10">
          <div>
            <label htmlFor="ann-inside" className="block text-neutral-400 mb-1">
              Inside Dhaka Delivery Charge (BDT)
            </label>
            <input
              id="ann-inside"
              type="number"
              min={0}
              value={insideDhakaCharge}
              onChange={(e) => setInsideDhakaCharge(Number(e.target.value))}
              className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 font-mono text-white rounded-sm"
            />
          </div>

          <div>
            <label htmlFor="ann-outside" className="block text-neutral-400 mb-1">
              Outside Dhaka Delivery Charge (BDT)
            </label>
            <input
              id="ann-outside"
              type="number"
              min={0}
              value={outsideDhakaCharge}
              onChange={(e) => setOutsideDhakaCharge(Number(e.target.value))}
              className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 font-mono text-white rounded-sm"
            />
          </div>

          <div>
            <label htmlFor="ann-free" className="block text-neutral-400 mb-1">
              Free Shipping Threshold (BDT)
            </label>
            <input
              id="ann-free"
              type="number"
              min={0}
              value={freeShippingThreshold}
              onChange={(e) => setFreeShippingThreshold(Number(e.target.value))}
              className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 font-mono text-white rounded-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-white/10">
          <div>
            <label htmlFor="ann-bg-hex" className="block text-neutral-400 mb-1">
              Background Color
            </label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="Announcement background color picker"
                value={sanitizeHexColor(backgroundColor, '#141414')}
                onChange={(e) => setBackgroundColor(e.target.value)}
                className="w-10 h-9 bg-[#0B0B0B] border border-white/15 rounded-sm cursor-pointer"
              />
              <input
                id="ann-bg-hex"
                type="text"
                value={backgroundColor}
                onChange={(e) => setBackgroundColor(e.target.value)}
                className="flex-1 bg-[#0B0B0B] border border-white/15 px-3 py-2 font-mono text-white rounded-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="ann-fg-hex" className="block text-neutral-400 mb-1">
              Text Color
            </label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="Announcement text color picker"
                value={sanitizeHexColor(textColor, '#C5A059')}
                onChange={(e) => setTextColor(e.target.value)}
                className="w-10 h-9 bg-[#0B0B0B] border border-white/15 rounded-sm cursor-pointer"
              />
              <input
                id="ann-fg-hex"
                type="text"
                value={textColor}
                onChange={(e) => setTextColor(e.target.value)}
                className="flex-1 bg-[#0B0B0B] border border-white/15 px-3 py-2 font-mono text-white rounded-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="ann-start" className="block text-neutral-400 mb-1">
              Start Schedule (Optional)
            </label>
            <input
              id="ann-start"
              type="datetime-local"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
              className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
            />
          </div>

          <div>
            <label htmlFor="ann-end" className="block text-neutral-400 mb-1">
              End Schedule (Optional)
            </label>
            <input
              id="ann-end"
              type="datetime-local"
              value={endsAt}
              onChange={(e) => setEndsAt(e.target.value)}
              className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => submitUpdate('published', publishNewVersion)}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] font-semibold rounded-sm disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{saving ? 'Publishing...' : 'Publish Live'}</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => submitUpdate('draft', false)}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#1C1C1C] hover:border-[#D4AF37] border border-white/15 text-neutral-200 font-medium rounded-sm disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save as Draft</span>
          </button>
        </div>
      </div>
    </div>
  );
}
