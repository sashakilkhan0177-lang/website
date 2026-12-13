import { useEffect, useState } from 'react';
import { Edit2, Eye, Plus, Sparkles, Trash2, Upload, X } from 'lucide-react';
import { apiFetch, uploadAdminImage } from '../../lib/api';
import type { PopupCampaign, PopupDeviceTarget, PopupFrequency } from '../../shared/types';
import { SafeImage } from '../SafeImage';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';

interface PopupManagerTabProps {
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

export function PopupManagerTab({ onRefreshStorefront }: PopupManagerTabProps) {
  const [popups, setPopups] = useState<PopupCampaign[]>([]);
  const [globalEnabled, setGlobalEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [pendingDeletePopup, setPendingDeletePopup] = useState<PopupCampaign | null>(null);
  const [confirmDeleting, setConfirmDeleting] = useState(false);
  const [confirmDeleteError, setConfirmDeleteError] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [offerText, setOfferText] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [bannerImage, setBannerImage] = useState('');
  const [ctaText, setCtaText] = useState('Explore Collection');
  const [ctaUrl, setCtaUrl] = useState('/shop');
  const [delaySeconds, setDelaySeconds] = useState(2);
  const [frequency, setFrequency] = useState<PopupFrequency>('once_per_session');
  const [deviceTarget, setDeviceTarget] = useState<PopupDeviceTarget>('both');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [status, setStatus] = useState<'draft' | 'published'>('published');
  const [uploadingBanner, setUploadingBanner] = useState(false);

  const loadPopups = async () => {
    try {
      const res = await apiFetch<{ popups: PopupCampaign[]; popupGlobalEnabled: boolean }>(
        '/api/admin/popups',
        { auth: 'admin' },
      );
      setPopups(res.popups || []);
      setGlobalEnabled(res.popupGlobalEnabled !== false);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPopups();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setTitle('');
    setDescription('');
    setOfferText('');
    setCouponCode('');
    setBannerImage('');
    setCtaText('Explore Collection');
    setCtaUrl('/shop');
    setDelaySeconds(2);
    setFrequency('once_per_session');
    setDeviceTarget('both');
    setStartsAt('');
    setEndsAt('');
    setStatus('published');
  };

  const openEdit = (p: PopupCampaign) => {
    setErrorMsg('');
    setFeedback('');
    setEditingId(p.id);
    setName(p.name);
    setTitle(p.title);
    setDescription(p.description || '');
    setOfferText(p.offerText || '');
    setCouponCode(p.couponCode || '');
    setBannerImage(p.bannerImage || '');
    setCtaText(p.ctaText || 'Explore Collection');
    setCtaUrl(p.ctaUrl || '/shop');
    setDelaySeconds(p.delaySeconds ?? 2);
    setFrequency(p.frequency);
    setDeviceTarget(p.deviceTarget);
    setStartsAt(toDatetimeLocal(p.startsAt));
    setEndsAt(toDatetimeLocal(p.endsAt));
    setStatus(p.status);
  };

  const handleToggleGlobal = async (nextEnabled: boolean) => {
    setErrorMsg('');
    setFeedback('');
    try {
      await apiFetch('/api/admin/popups/global', {
        method: 'PATCH',
        auth: 'admin',
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      setGlobalEnabled(nextEnabled);
      await onRefreshStorefront();
      setFeedback(nextEnabled ? 'Storefront popups enabled.' : 'All storefront popups paused.');
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const handleBannerUpload = async (file: File | null) => {
    if (!file) return;
    setErrorMsg('');
    setUploadingBanner(true);
    try {
      const url = await uploadAdminImage(file, { folder: 'banners' });
      setBannerImage(url);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setUploadingBanner(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback('');
    setErrorMsg('');
    try {
      const payload = {
        name: name.trim(),
        title: title.trim(),
        description: description.trim(),
        offerText: offerText.trim(),
        couponCode: couponCode.trim().toUpperCase(),
        bannerImage: bannerImage.trim(),
        ctaText: ctaText.trim() || 'Shop Now',
        ctaUrl: ctaUrl.trim() || '/shop',
        delaySeconds: Number(delaySeconds) || 0,
        frequency,
        deviceTarget,
        startsAt: startsAt ? new Date(startsAt).toISOString() : null,
        endsAt: endsAt ? new Date(endsAt).toISOString() : null,
        status,
      };
      if (editingId) {
        const res = await apiFetch<{ popup: PopupCampaign }>(`/api/admin/popups/${editingId}`, {
          method: 'PUT',
          auth: 'admin',
          body: JSON.stringify(payload),
        });
        setFeedback(`Updated popup "${res.popup.name}".`);
      } else {
        const res = await apiFetch<{ popup: PopupCampaign }>('/api/admin/popups', {
          method: 'POST',
          auth: 'admin',
          body: JSON.stringify(payload),
        });
        setFeedback(`Created popup "${res.popup.name}".`);
      }
      resetForm();
      await Promise.all([loadPopups(), onRefreshStorefront()]);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleQuickToggleStatus = async (p: PopupCampaign) => {
    setErrorMsg('');
    setFeedback('');
    const nextStatus = p.status === 'published' ? 'draft' : 'published';
    try {
      await apiFetch(`/api/admin/popups/${p.id}`, {
        method: 'PUT',
        auth: 'admin',
        body: JSON.stringify({
          name: p.name,
          title: p.title,
          description: p.description,
          offerText: p.offerText || '',
          couponCode: p.couponCode || '',
          bannerImage: p.bannerImage || '',
          ctaText: p.ctaText,
          ctaUrl: p.ctaUrl,
          delaySeconds: p.delaySeconds,
          frequency: p.frequency,
          deviceTarget: p.deviceTarget,
          startsAt: p.startsAt || null,
          endsAt: p.endsAt || null,
          status: nextStatus,
        }),
      });
      await Promise.all([loadPopups(), onRefreshStorefront()]);
      setFeedback(`Popup "${p.name}" set to ${nextStatus === 'published' ? 'Published' : 'Draft'}.`);
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const executeConfirmDelete = async () => {
    if (!pendingDeletePopup) return;
    setConfirmDeleting(true);
    setConfirmDeleteError('');
    setErrorMsg('');
    setFeedback('');
    try {
      await apiFetch(`/api/admin/popups/${pendingDeletePopup.id}`, {
        method: 'DELETE',
        auth: 'admin',
      });
      if (editingId === pendingDeletePopup.id) resetForm();
      const deletedName = pendingDeletePopup.name;
      setPendingDeletePopup(null);
      await Promise.all([loadPopups(), onRefreshStorefront()]);
      setFeedback(`Deleted popup "${deletedName}".`);
    } catch (err) {
      setConfirmDeleteError((err as Error).message);
    } finally {
      setConfirmDeleting(false);
    }
  };

  if (loading) {
    return <p className="text-xs text-neutral-400">Loading popup campaigns...</p>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">Popup Management</h2>
          <p className="text-xs text-neutral-400 mt-0.5">
            Create luxury promotional popups with banners, promo codes, device targeting, display frequency, and schedule windows.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="inline-flex items-center gap-2 px-3 py-2 bg-[#141414] border border-white/15 rounded-sm cursor-pointer">
            <input
              type="checkbox"
              checked={globalEnabled}
              onChange={(e) => handleToggleGlobal(e.target.checked)}
              className="accent-[#D4AF37]"
            />
            <span className="text-white font-medium">
              Global Popups: {globalEnabled ? 'Enabled' : 'Disabled'}
            </span>
          </label>
          <button
            type="button"
            onClick={resetForm}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] font-semibold rounded-sm"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Popup</span>
          </button>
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Popup Campaigns List */}
        <div className="lg:col-span-6 space-y-3">
          {popups.length === 0 ? (
            <div className="bg-[#141414] border border-white/10 p-8 rounded-sm text-center text-xs text-neutral-400">
              No popup campaigns created yet. Use the form on the right to create your first promotional popup.
            </div>
          ) : (
            popups.map((p) => (
              <div
                key={p.id}
                className="bg-[#141414] border border-white/10 p-4 rounded-sm flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    {p.bannerImage && (
                      <div className="w-16 h-12 bg-[#0B0B0B] border border-white/10 rounded-sm overflow-hidden shrink-0">
                        <SafeImage src={p.bannerImage} alt={p.title} className="w-full h-full object-cover" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate">{p.name}</p>
                      <p className="text-xs text-[#D4AF37] truncate">{p.title}</p>
                      <p className="text-[11px] text-neutral-400 mt-1">
                        Device: <span className="text-neutral-200">{p.deviceTarget}</span> · Delay:{' '}
                        <span className="font-mono text-neutral-200">{p.delaySeconds}s</span> ·{' '}
                        {p.frequency.replace(/_/g, ' ')}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleQuickToggleStatus(p)}
                    className={`px-2 py-0.5 text-[10px] uppercase tracking-wider rounded-sm border shrink-0 ${
                      p.status === 'published'
                        ? 'border-emerald-500/30 text-emerald-400 bg-emerald-500/10'
                        : 'border-white/15 text-neutral-400 bg-white/5'
                    }`}
                  >
                    {p.status}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10 text-[11px]">
                  <div className="text-neutral-400">
                    {p.couponCode ? (
                      <span>
                        Code: <span className="font-mono text-[#D4AF37]">{p.couponCode}</span>
                      </span>
                    ) : (
                      <span>CTA: {p.ctaText} ({p.ctaUrl})</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        openEdit(p);
                        setPreviewOpen(true);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 text-neutral-300 hover:text-[#D4AF37]"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Preview</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(p)}
                      aria-label={`Edit popup ${p.name}`}
                      className="p-1 text-neutral-300 hover:text-[#D4AF37]"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteError('');
                        setPendingDeletePopup(p);
                      }}
                      aria-label={`Delete popup ${p.name}`}
                      className="p-1 text-neutral-400 hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Popup Create / Edit Form */}
        <form
          onSubmit={handleSave}
          className="lg:col-span-6 bg-[#141414] border border-white/10 p-6 rounded-sm space-y-4 text-xs h-fit"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-white">
              {editingId ? `Edit Popup: ${name}` : 'Create Promotional Popup'}
            </h3>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setPreviewOpen(true)}
                className="inline-flex items-center gap-1 text-[#D4AF37] hover:underline"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Live Preview</span>
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-neutral-400 hover:text-white"
                >
                  Cancel
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="pop-name" className="block text-neutral-400 mb-1">
                Campaign Name *
              </label>
              <input
                id="pop-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Eid Gold Collection Drop"
                className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
              />
            </div>

            <div>
              <label htmlFor="pop-offer" className="block text-neutral-400 mb-1">
                Offer Badge Text
              </label>
              <input
                id="pop-offer"
                type="text"
                value={offerText}
                onChange={(e) => setOfferText(e.target.value)}
                placeholder="Exclusive 10% Welcome Offer"
                className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="pop-title" className="block text-neutral-400 mb-1">
                Popup Headline Title *
              </label>
              <input
                id="pop-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Elevate Your Wardrobe This Season"
                className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="pop-desc" className="block text-neutral-400 mb-1">
                Description
              </label>
              <textarea
                id="pop-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Unlock priority pricing on signature heavyweight hoodies, sneakers, and timepieces."
                className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
              />
            </div>

            <div>
              <label htmlFor="pop-coupon" className="block text-neutral-400 mb-1">
                Coupon Code (optional)
              </label>
              <input
                id="pop-coupon"
                type="text"
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                placeholder="BRELVANO10"
                className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 font-mono text-white rounded-sm"
              />
            </div>

            <div>
              <label htmlFor="pop-delay" className="block text-neutral-400 mb-1">
                Show After Delay (Seconds)
              </label>
              <input
                id="pop-delay"
                type="number"
                min={0}
                max={60}
                value={delaySeconds}
                onChange={(e) => setDelaySeconds(Number(e.target.value))}
                className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 font-mono text-white rounded-sm"
              />
            </div>

            <div>
              <label htmlFor="pop-cta-text" className="block text-neutral-400 mb-1">
                Button Text *
              </label>
              <input
                id="pop-cta-text"
                type="text"
                required
                value={ctaText}
                onChange={(e) => setCtaText(e.target.value)}
                className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
              />
            </div>

            <div>
              <label htmlFor="pop-cta-url" className="block text-neutral-400 mb-1">
                Button Destination URL *
              </label>
              <input
                id="pop-cta-url"
                type="text"
                required
                value={ctaUrl}
                onChange={(e) => setCtaUrl(e.target.value)}
                placeholder="/shop"
                className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
              />
            </div>

            <div>
              <label htmlFor="pop-freq" className="block text-neutral-400 mb-1">
                Display Frequency
              </label>
              <select
                id="pop-freq"
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as PopupFrequency)}
                className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
              >
                <option value="once_per_session">Once per session</option>
                <option value="once_per_visitor">Once per visitor</option>
                <option value="every_24h">Once every 24 hours</option>
                <option value="always">Every storefront visit</option>
              </select>
            </div>

            <div>
              <label htmlFor="pop-device" className="block text-neutral-400 mb-1">
                Device Targeting
              </label>
              <select
                id="pop-device"
                value={deviceTarget}
                onChange={(e) => setDeviceTarget(e.target.value as PopupDeviceTarget)}
                className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
              >
                <option value="both">Desktop &amp; Mobile</option>
                <option value="desktop">Desktop Only</option>
                <option value="mobile">Mobile Only</option>
              </select>
            </div>

            <div>
              <label htmlFor="pop-start" className="block text-neutral-400 mb-1">
                Schedule Start
              </label>
              <input
                id="pop-start"
                type="datetime-local"
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
                className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
              />
            </div>

            <div>
              <label htmlFor="pop-end" className="block text-neutral-400 mb-1">
                Schedule End
              </label>
              <input
                id="pop-end"
                type="datetime-local"
                value={endsAt}
                onChange={(e) => setEndsAt(e.target.value)}
                className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
              />
            </div>
          </div>

          <div>
            <span className="block text-neutral-400 mb-1.5">Popup Banner Image</span>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#0B0B0B] border border-dashed border-[#D4AF37]/50 hover:border-[#D4AF37] text-neutral-200 rounded-sm cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>{uploadingBanner ? 'Uploading...' : 'Upload Image'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="sr-only"
                  onChange={(e) => handleBannerUpload(e.target.files?.[0] || null)}
                />
              </label>
              <input
                type="text"
                value={bannerImage}
                onChange={(e) => setBannerImage(e.target.value)}
                placeholder="Or paste /uploads/... or https://... image URL"
                className="flex-1 min-w-[200px] bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10">
            <select
              aria-label="Popup publish status"
              value={status}
              onChange={(e) => setStatus(e.target.value as 'draft' | 'published')}
              className="bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
            >
              <option value="published">Published (Active on Storefront)</option>
              <option value="draft">Draft (Saved Only)</option>
            </select>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] font-semibold rounded-sm disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : editingId ? 'Save Popup' : 'Create Popup'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Live Preview Modal */}
      {previewOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Popup live preview"
          onClick={() => setPreviewOpen(false)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-lg bg-[#0B0B0B] border border-[#D4AF37]/40 rounded-sm overflow-hidden shadow-2xl"
          >
            <button
              type="button"
              onClick={() => setPreviewOpen(false)}
              aria-label="Close popup preview"
              className="absolute top-3 right-3 z-10 w-8 h-8 flex items-center justify-center bg-[#0B0B0B]/80 border border-white/15 text-neutral-300 hover:text-white rounded-sm"
            >
              <X className="w-4 h-4" />
            </button>
            {bannerImage && (
              <div className="w-full h-48 bg-[#141414] border-b border-white/10 overflow-hidden">
                <SafeImage src={bannerImage} alt={title || 'Popup preview'} className="w-full h-full object-cover" />
              </div>
            )}
            <div className="p-7 text-center">
              {offerText && (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-[#D4AF37] text-[11px] font-semibold uppercase tracking-widest rounded-sm mb-3">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{offerText}</span>
                </div>
              )}
              <h3 className="font-display text-2xl font-semibold text-white">
                {title || 'Popup Headline Title'}
              </h3>
              {description && (
                <p className="mt-2.5 text-sm text-neutral-300 max-w-md mx-auto">{description}</p>
              )}
              {couponCode && (
                <div className="mt-4 inline-flex items-center gap-2 px-4 py-1.5 bg-[#141414] border border-dashed border-[#D4AF37]/60 rounded-sm">
                  <span className="text-xs text-neutral-400">Code:</span>
                  <span className="font-mono text-sm font-bold text-[#D4AF37]">
                    {couponCode.toUpperCase()}
                  </span>
                </div>
              )}
              <div className="mt-6">
                <button
                  type="button"
                  onClick={() => setPreviewOpen(false)}
                  className="px-6 py-2.5 bg-[#D4AF37] text-[#0B0B0B] text-xs font-semibold uppercase tracking-wider rounded-sm"
                >
                  {ctaText || 'Explore Collection'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDeleteModal
        open={Boolean(pendingDeletePopup)}
        title="Delete Promotional Popup"
        itemName={pendingDeletePopup?.name || ''}
        itemMeta={pendingDeletePopup ? `${pendingDeletePopup.title} · ${pendingDeletePopup.status}` : undefined}
        description="This popup campaign will be permanently removed from MongoDB and will no longer display to storefront visitors."
        deleting={confirmDeleting}
        errorMsg={confirmDeleteError}
        onCancel={() => {
          if (!confirmDeleting) {
            setPendingDeletePopup(null);
            setConfirmDeleteError('');
          }
        }}
        onConfirm={executeConfirmDelete}
      />
    </div>
  );
}
