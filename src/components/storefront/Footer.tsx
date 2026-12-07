import { Clock, ExternalLink, Mail, MapPin, MessageCircle, Phone } from 'lucide-react';
import { sanitizeSafeActionUrl } from '../../shared/commerce';
import type { Category, StoreSettings } from '../../shared/types';
import { BrandMark } from '../BrandMark';

interface FooterProps {
  categories: Category[];
  settings: StoreSettings;
  cookieConsent: 'accepted' | 'essential';
  onConsentChange: (choice: 'accepted' | 'essential') => void;
  onNavigate: (path: string) => void;
}

export function Footer({
  categories,
  settings,
  cookieConsent,
  onConsentChange,
  onNavigate,
}: FooterProps) {
  const contact = settings.contact || {
    businessName: settings.brandName,
    phone: settings.storePhone,
    whatsappNumber: '',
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
  const phoneText = contact.phone || settings.storePhone;
  const emailText = contact.email || settings.storeEmail;
  const addressText = contact.address || settings.storeAddress;
  const hoursText = contact.openingHours || settings.storeHours;
  const cleanDigits = phoneText.replace(/[^\d]/g, '');
  const whatsappDigits = (contact.whatsappNumber || '').replace(/[^\d]/g, '');
  const socialLinks = [
    { label: 'Facebook', url: sanitizeSafeActionUrl(contact.facebookUrl || '') },
    { label: 'Instagram', url: sanitizeSafeActionUrl(contact.instagramUrl || '') },
    { label: 'TikTok', url: sanitizeSafeActionUrl(contact.tiktokUrl || '') },
    { label: 'YouTube', url: sanitizeSafeActionUrl(contact.youtubeUrl || '') },
    ...(contact.otherSocialLinks || []).map((l) => ({
      label: l.label || l.platform,
      url: sanitizeSafeActionUrl(l.url || ''),
    })),
  ].filter((s) => Boolean(s.url));

  return (
    <footer className="bg-[#0B0B0B] border-t border-white/10 text-neutral-300">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-10">
        {/* Brand Identity */}
        <div>
          <BrandMark size="md" showWordmark showTagline />
          <p className="mt-4 text-sm text-neutral-400 leading-relaxed">
            At Brelvano, we believe great style starts with the little things. From everyday outfits
            to handcrafted sneakers and signature watches, we craft styles you feel confident wearing.
          </p>
        </div>

        {/* Collections */}
        <div>
          <h3 className="font-display text-sm font-semibold text-white tracking-wide mb-4">
            Collections
          </h3>
          <ul className="space-y-2.5 text-sm">
            {categories.map((cat) => (
              <li key={cat.id}>
                <a
                  href={`/category/${cat.slug}`}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(`/category/${cat.slug}`);
                  }}
                  className="text-neutral-400 hover:text-[#D4AF37] transition-colors"
                >
                  {cat.name}
                </a>
              </li>
            ))}
          </ul>
        </div>

        {/* Client Services */}
        <div>
          <h3 className="font-display text-sm font-semibold text-white tracking-wide mb-4">
            Client Services
          </h3>
          <ul className="space-y-2.5 text-sm">
            <li>
              <a
                href="/shop"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/shop');
                }}
                className="text-neutral-400 hover:text-[#D4AF37] transition-colors"
              >
                All Collections
              </a>
            </li>
            <li>
              <a
                href="/track-order"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/track-order');
                }}
                className="text-neutral-400 hover:text-[#D4AF37] transition-colors"
              >
                Track Your Order
              </a>
            </li>
            <li>
              <a
                href="/account"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/account');
                }}
                className="text-neutral-400 hover:text-[#D4AF37] transition-colors"
              >
                Customer Account &amp; Wishlist
              </a>
            </li>
            <li>
              <a
                href="/contact"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/contact');
                }}
                className="text-neutral-400 hover:text-[#D4AF37] transition-colors"
              >
                Contact &amp; Concierge
              </a>
            </li>
          </ul>
        </div>

        {/* Official Contact Details */}
        <div>
          <h3 className="font-display text-sm font-semibold text-white tracking-wide mb-4">
            Contact {contact.businessName || settings.brandName}
          </h3>
          <ul className="space-y-3 text-sm text-neutral-400">
            <li className="flex items-start gap-2.5">
              <MapPin className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
              <span>{addressText}</span>
            </li>
            <li className="flex items-center gap-2.5">
              <Mail className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <a
                href={`mailto:${emailText}`}
                className="hover:text-[#D4AF37] transition-colors break-all"
              >
                {emailText}
              </a>
            </li>
            <li className="flex items-center gap-2.5">
              <Phone className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <a
                href={`tel:+${cleanDigits}`}
                className="hover:text-[#D4AF37] transition-colors tabular-nums"
              >
                {phoneText}
              </a>
            </li>
            {whatsappDigits && (
              <li className="flex items-center gap-2.5">
                <MessageCircle className="w-4 h-4 text-[#D4AF37] shrink-0" />
                <a
                  href={`https://wa.me/${whatsappDigits}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[#D4AF37] transition-colors tabular-nums"
                >
                  WhatsApp: {contact.whatsappNumber}
                </a>
              </li>
            )}
            <li className="flex items-center gap-2.5">
              <Clock className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span>{hoursText}</span>
            </li>
          </ul>

          {socialLinks.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-2">
              {socialLinks.map((soc) => (
                <a
                  key={`${soc.label}:${soc.url}`}
                  href={soc.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#141414] border border-white/10 hover:border-[#D4AF37]/70 text-[11px] text-neutral-300 hover:text-[#D4AF37] rounded-sm transition-colors"
                >
                  <span>{soc.label}</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
              ))}
            </div>
          )}

          <p className="mt-4 text-xs text-neutral-500">
            Inside Dhaka: ৳{settings.insideDhakaCharge} · Outside Dhaka: ৳{settings.outsideDhakaCharge}
            {settings.freeShippingThreshold > 0
              ? ` · Free over ৳${settings.freeShippingThreshold.toLocaleString()}`
              : ''}
          </p>
        </div>
      </div>

      <div className="border-t border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-neutral-500">
          <p>© {new Date().getFullYear()} {contact.businessName || settings.brandName}. All rights reserved.</p>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <span>Payments: Cash on Delivery · bKash · Nagad · Cards</span>
            <span className="inline-flex items-center gap-1.5 text-neutral-400">
              <span>Privacy:</span>
              <button
                type="button"
                onClick={() => onConsentChange('accepted')}
                className={`transition-colors ${
                  cookieConsent === 'accepted' ? 'text-[#D4AF37] font-medium' : 'hover:text-white'
                }`}
              >
                All Analytics
              </button>
              <span className="text-neutral-600">/</span>
              <button
                type="button"
                onClick={() => onConsentChange('essential')}
                className={`transition-colors ${
                  cookieConsent === 'essential' ? 'text-[#D4AF37] font-medium' : 'hover:text-white'
                }`}
              >
                Essential Only
              </button>
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}
