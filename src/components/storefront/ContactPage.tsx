import { ArrowRight, Clock, ExternalLink, Mail, MapPin, MessageCircle, Phone } from 'lucide-react';
import { sanitizeSafeActionUrl } from '../../shared/commerce';
import type { StoreSettings } from '../../shared/types';

interface ContactPageProps {
  settings: StoreSettings;
  onNavigate: (path: string) => void;
}

export function ContactPage({ settings, onNavigate }: ContactPageProps) {
  const contact = settings.contact || {
    businessName: settings.brandName,
    phone: settings.storePhone,
    whatsappNumber: settings.storePhone,
    email: settings.storeEmail,
    address: settings.storeAddress,
    facebookUrl: '',
    instagramUrl: '',
    tiktokUrl: '',
    youtubeUrl: '',
    otherSocialLinks: [],
    customerSupportInfo: '',
    openingHours: settings.storeHours,
  };

  const phoneDigits = (contact.phone || settings.storePhone).replace(/[^\d]/g, '');
  const whatsappDigits = (contact.whatsappNumber || '').replace(/[^\d]/g, '');

  const socialItems = [
    { label: 'Facebook', url: sanitizeSafeActionUrl(contact.facebookUrl || '') },
    { label: 'Instagram', url: sanitizeSafeActionUrl(contact.instagramUrl || '') },
    { label: 'TikTok', url: sanitizeSafeActionUrl(contact.tiktokUrl || '') },
    { label: 'YouTube', url: sanitizeSafeActionUrl(contact.youtubeUrl || '') },
    ...(contact.otherSocialLinks || []).map((link) => ({
      label: link.label || link.platform,
      url: sanitizeSafeActionUrl(link.url || ''),
    })),
  ].filter((s) => Boolean(s.url));

  return (
    <main className="bg-[#0B0B0B] text-white py-14 sm:py-20">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <p className="text-xs text-[#D4AF37] tracking-[0.25em] uppercase font-medium">
            Client Concierge
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-white mt-2">
            Contact {contact.businessName || settings.brandName}
          </h1>
          <p className="mt-4 text-sm sm:text-base text-neutral-300 leading-relaxed">
            {contact.customerSupportInfo ||
              'Dedicated client concierge for sizing advice, courier dispatch updates, and priority gift packaging across Bangladesh.'}
          </p>
        </div>

        <div className="mt-10 grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-[#141414] border border-white/10 rounded-sm p-6 sm:p-8 space-y-5">
            <h2 className="font-display text-lg font-semibold text-white">Direct Channels</h2>

            <div className="flex items-start gap-3 text-sm">
              <Phone className="w-4 h-4 text-[#D4AF37] shrink-0 mt-1" />
              <div>
                <p className="text-xs text-neutral-400">Telephone</p>
                <a
                  href={`tel:+${phoneDigits}`}
                  className="text-white hover:text-[#D4AF37] font-medium tabular-nums"
                >
                  {contact.phone || settings.storePhone}
                </a>
              </div>
            </div>

            {whatsappDigits && (
              <div className="flex items-start gap-3 text-sm">
                <MessageCircle className="w-4 h-4 text-[#D4AF37] shrink-0 mt-1" />
                <div>
                  <p className="text-xs text-neutral-400">WhatsApp Concierge</p>
                  <a
                    href={`https://wa.me/${whatsappDigits}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-white hover:text-[#D4AF37] font-medium tabular-nums inline-flex items-center gap-1.5"
                  >
                    <span>{contact.whatsappNumber}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            )}

            <div className="flex items-start gap-3 text-sm">
              <Mail className="w-4 h-4 text-[#D4AF37] shrink-0 mt-1" />
              <div>
                <p className="text-xs text-neutral-400">Official Email</p>
                <a
                  href={`mailto:${contact.email || settings.storeEmail}`}
                  className="text-white hover:text-[#D4AF37] font-medium break-all"
                >
                  {contact.email || settings.storeEmail}
                </a>
              </div>
            </div>
          </div>

          <div className="bg-[#141414] border border-white/10 rounded-sm p-6 sm:p-8 space-y-5">
            <h2 className="font-display text-lg font-semibold text-white">Atelier &amp; Hours</h2>

            <div className="flex items-start gap-3 text-sm">
              <MapPin className="w-4 h-4 text-[#D4AF37] shrink-0 mt-1" />
              <div>
                <p className="text-xs text-neutral-400">Business Address</p>
                <p className="text-white leading-relaxed">{contact.address || settings.storeAddress}</p>
              </div>
            </div>

            <div className="flex items-start gap-3 text-sm">
              <Clock className="w-4 h-4 text-[#D4AF37] shrink-0 mt-1" />
              <div>
                <p className="text-xs text-neutral-400">Opening Hours</p>
                <p className="text-white">{contact.openingHours || settings.storeHours}</p>
              </div>
            </div>

            <div className="pt-2 border-t border-white/10">
              <p className="text-xs text-neutral-400">Delivery Rates</p>
              <p className="text-sm text-neutral-200 mt-1">
                Inside Dhaka: ৳{settings.insideDhakaCharge} · Outside Dhaka: ৳{settings.outsideDhakaCharge}
                {settings.freeShippingThreshold > 0
                  ? ` · Free shipping over ৳${settings.freeShippingThreshold.toLocaleString()}`
                  : ''}
              </p>
            </div>
          </div>
        </div>

        {socialItems.length > 0 && (
          <div className="mt-6 bg-[#141414] border border-white/10 rounded-sm p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-white">Social Channels</h2>
              <p className="text-xs text-neutral-400 mt-0.5">
                Follow new releases and seasonal edits from {contact.businessName || settings.brandName}.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {socialItems.map((item) => (
                <a
                  key={`${item.label}:${item.url}`}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0B0B0B] border border-white/15 hover:border-[#D4AF37] text-xs font-medium text-neutral-200 hover:text-[#D4AF37] rounded-sm transition-colors"
                >
                  <span>{item.label}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              ))}
            </div>
          </div>
        )}

        <div className="mt-10 flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={() => onNavigate('/track-order')}
            className="inline-flex items-center gap-2 px-6 py-3 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold tracking-wider uppercase rounded-sm"
          >
            <span>Track Existing Order</span>
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/shop')}
            className="px-6 py-3 border border-white/15 hover:border-[#D4AF37] text-xs font-medium text-neutral-200 hover:text-[#D4AF37] rounded-sm"
          >
            Explore Catalog
          </button>
        </div>
      </div>
    </main>
  );
}
