import { useEffect, useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import type { ContactSocialLink, StoreContactInfo } from '../../shared/types';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';

interface ContactInfoTabProps {
  onRefreshStorefront: () => Promise<void>;
}

const EMPTY_CONTACT: StoreContactInfo = {
  businessName: 'Brelvano',
  phone: '',
  whatsappNumber: '',
  email: '',
  address: '',
  facebookUrl: '',
  instagramUrl: '',
  tiktokUrl: '',
  youtubeUrl: '',
  otherSocialLinks: [],
  customerSupportInfo: '',
  openingHours: '',
};

export function ContactInfoTab({ onRefreshStorefront }: ContactInfoTabProps) {
  const [contact, setContact] = useState<StoreContactInfo>(EMPTY_CONTACT);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [pendingRemoveLinkIdx, setPendingRemoveLinkIdx] = useState<number | null>(null);

  useEffect(() => {
    apiFetch<{ contact: StoreContactInfo }>('/api/admin/contact', { auth: 'admin' })
      .then((res) => {
        setContact({
          ...EMPTY_CONTACT,
          ...res.contact,
          otherSocialLinks: res.contact.otherSocialLinks || [],
        });
      })
      .catch((err) => setErrorMsg((err as Error).message))
      .finally(() => setLoading(false));
  }, []);

  const addOtherLink = () => {
    setContact((prev) => ({
      ...prev,
      otherSocialLinks: [
        ...(prev.otherSocialLinks || []),
        { platform: '', label: '', url: '' },
      ],
    }));
  };

  const updateOtherLink = (idx: number, patch: Partial<ContactSocialLink>) => {
    setContact((prev) => ({
      ...prev,
      otherSocialLinks: (prev.otherSocialLinks || []).map((item, i) =>
        i === idx ? { ...item, ...patch } : item,
      ),
    }));
  };

  const removeOtherLink = (idx: number) => {
    setContact((prev) => ({
      ...prev,
      otherSocialLinks: (prev.otherSocialLinks || []).filter((_, i) => i !== idx),
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback('');
    setErrorMsg('');
    try {
      const cleanedOthers = (contact.otherSocialLinks || []).filter(
        (l) => l.platform.trim() && l.url.trim(),
      );
      const res = await apiFetch<{ contact: StoreContactInfo }>('/api/admin/contact', {
        method: 'PUT',
        auth: 'admin',
        body: JSON.stringify({
          ...contact,
          otherSocialLinks: cleanedOthers,
        }),
      });
      setContact({ ...EMPTY_CONTACT, ...res.contact, otherSocialLinks: res.contact.otherSocialLinks || [] });
      await onRefreshStorefront();
      setFeedback('Contact information updated across the footer and public /contact page.');
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <p className="text-xs text-neutral-400">Loading contact settings...</p>;
  }

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-white/10">
        <h2 className="font-display text-lg font-semibold text-white">Contact Information</h2>
        <p className="text-xs text-neutral-400 mt-0.5">
          Manage official phone numbers, WhatsApp concierge, address, opening hours, and social profiles displayed on the storefront footer and Contact page.
        </p>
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

      <form
        onSubmit={handleSubmit}
        className="bg-[#141414] border border-white/10 p-6 rounded-sm space-y-6"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div>
            <label htmlFor="cnt-biz" className="block text-neutral-400 mb-1">
              Business Name *
            </label>
            <input
              id="cnt-biz"
              type="text"
              required
              value={contact.businessName}
              onChange={(e) => setContact({ ...contact, businessName: e.target.value })}
              className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
            />
          </div>

          <div>
            <label htmlFor="cnt-email" className="block text-neutral-400 mb-1">
              Official Email *
            </label>
            <input
              id="cnt-email"
              type="email"
              required
              value={contact.email}
              onChange={(e) => setContact({ ...contact, email: e.target.value })}
              className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
            />
          </div>

          <div>
            <label htmlFor="cnt-phone" className="block text-neutral-400 mb-1">
              Phone Number *
            </label>
            <input
              id="cnt-phone"
              type="text"
              required
              value={contact.phone}
              onChange={(e) => setContact({ ...contact, phone: e.target.value })}
              className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
            />
          </div>

          <div>
            <label htmlFor="cnt-wa" className="block text-neutral-400 mb-1">
              WhatsApp Number
            </label>
            <input
              id="cnt-wa"
              type="text"
              value={contact.whatsappNumber}
              onChange={(e) => setContact({ ...contact, whatsappNumber: e.target.value })}
              placeholder="+880 1812-102233"
              className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="cnt-addr" className="block text-neutral-400 mb-1">
              Business Address *
            </label>
            <input
              id="cnt-addr"
              type="text"
              required
              value={contact.address}
              onChange={(e) => setContact({ ...contact, address: e.target.value })}
              className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
            />
          </div>

          <div>
            <label htmlFor="cnt-hours" className="block text-neutral-400 mb-1">
              Opening Hours *
            </label>
            <input
              id="cnt-hours"
              type="text"
              required
              value={contact.openingHours}
              onChange={(e) => setContact({ ...contact, openingHours: e.target.value })}
              placeholder="Always open · 10:00 AM – 10:00 PM BST"
              className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
            />
          </div>

          <div>
            <label htmlFor="cnt-support" className="block text-neutral-400 mb-1">
              Customer Support Details
            </label>
            <input
              id="cnt-support"
              type="text"
              value={contact.customerSupportInfo}
              onChange={(e) => setContact({ ...contact, customerSupportInfo: e.target.value })}
              placeholder="Concierge assistance, sizing help, order dispatch inquiries"
              className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
            />
          </div>
        </div>

        <div className="pt-4 border-t border-white/10 space-y-4 text-xs">
          <h3 className="font-display text-sm font-semibold text-white">Social Media Links</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="cnt-fb" className="block text-neutral-400 mb-1">
                Facebook URL
              </label>
              <input
                id="cnt-fb"
                type="url"
                value={contact.facebookUrl}
                onChange={(e) => setContact({ ...contact, facebookUrl: e.target.value })}
                placeholder="https://facebook.com/brelvano"
                className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
              />
            </div>

            <div>
              <label htmlFor="cnt-ig" className="block text-neutral-400 mb-1">
                Instagram URL
              </label>
              <input
                id="cnt-ig"
                type="url"
                value={contact.instagramUrl}
                onChange={(e) => setContact({ ...contact, instagramUrl: e.target.value })}
                placeholder="https://instagram.com/brelvano"
                className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
              />
            </div>

            <div>
              <label htmlFor="cnt-tt" className="block text-neutral-400 mb-1">
                TikTok URL
              </label>
              <input
                id="cnt-tt"
                type="url"
                value={contact.tiktokUrl || ''}
                onChange={(e) => setContact({ ...contact, tiktokUrl: e.target.value })}
                placeholder="https://tiktok.com/@brelvano"
                className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
              />
            </div>

            <div>
              <label htmlFor="cnt-yt" className="block text-neutral-400 mb-1">
                YouTube URL
              </label>
              <input
                id="cnt-yt"
                type="url"
                value={contact.youtubeUrl || ''}
                onChange={(e) => setContact({ ...contact, youtubeUrl: e.target.value })}
                placeholder="https://youtube.com/@brelvano"
                className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
              />
            </div>
          </div>

          <div className="space-y-2.5 pt-2">
            <div className="flex items-center justify-between">
              <span className="text-neutral-400">Additional Social Profiles</span>
              <button
                type="button"
                onClick={addOtherLink}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#1C1C1C] border border-white/15 hover:border-[#D4AF37] text-neutral-200 rounded-sm"
              >
                <Plus className="w-3 h-3" />
                <span>Add Link</span>
              </button>
            </div>
            {(contact.otherSocialLinks || []).map((link, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                <input
                  type="text"
                  placeholder="Platform (e.g. X, Threads)"
                  value={link.platform}
                  onChange={(e) => updateOtherLink(idx, { platform: e.target.value })}
                  className="sm:col-span-3 bg-[#0B0B0B] border border-white/15 px-2.5 py-2 text-white rounded-sm"
                />
                <input
                  type="text"
                  placeholder="Display Label (optional)"
                  value={link.label || ''}
                  onChange={(e) => updateOtherLink(idx, { label: e.target.value })}
                  className="sm:col-span-3 bg-[#0B0B0B] border border-white/15 px-2.5 py-2 text-white rounded-sm"
                />
                <input
                  type="url"
                  placeholder="https://..."
                  value={link.url}
                  onChange={(e) => updateOtherLink(idx, { url: e.target.value })}
                  className="sm:col-span-5 bg-[#0B0B0B] border border-white/15 px-2.5 py-2 text-white rounded-sm"
                />
                <button
                  type="button"
                  onClick={() => setPendingRemoveLinkIdx(idx)}
                  aria-label="Remove social link"
                  className="sm:col-span-1 p-2 text-neutral-400 hover:text-red-400 flex justify-center"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{saving ? 'Saving...' : 'Save Contact Information'}</span>
        </button>
      </form>

      <ConfirmDeleteModal
        open={pendingRemoveLinkIdx !== null}
        title="Remove Social Profile"
        itemName={
          pendingRemoveLinkIdx !== null
            ? contact.otherSocialLinks?.[pendingRemoveLinkIdx]?.platform ||
              contact.otherSocialLinks?.[pendingRemoveLinkIdx]?.url ||
              `Social Link #${pendingRemoveLinkIdx + 1}`
            : ''
        }
        description="Remove this social profile from the contact settings? Save Contact Information afterwards to publish changes."
        confirmLabel="Confirm Remove"
        onCancel={() => setPendingRemoveLinkIdx(null)}
        onConfirm={() => {
          if (pendingRemoveLinkIdx !== null) {
            removeOtherLink(pendingRemoveLinkIdx);
            setPendingRemoveLinkIdx(null);
          }
        }}
      />
    </div>
  );
}
