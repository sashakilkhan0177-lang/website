import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { isWithinScheduleWindow, sanitizeHexColor } from '../../shared/commerce';
import type { AnnouncementBanner } from '../../shared/types';

const DISMISSED_ANNOUNCEMENT_KEY = 'brv_dismissed_announcement_id';

interface AnnouncementBarProps {
  announcement: AnnouncementBanner | null;
}

export function AnnouncementBar({ announcement }: AnnouncementBarProps) {
  const [dismissedId, setDismissedId] = useState<string>(() => {
    try {
      return window.localStorage.getItem(DISMISSED_ANNOUNCEMENT_KEY) || '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    try {
      setDismissedId(window.localStorage.getItem(DISMISSED_ANNOUNCEMENT_KEY) || '');
    } catch {
      // ignore storage access errors
    }
  }, [announcement?.id]);

  if (!announcement) return null;
  if (!announcement.enabled || announcement.status !== 'published') return null;
  if (!announcement.text?.trim()) return null;
  if (!isWithinScheduleWindow(announcement.startsAt, announcement.endsAt)) return null;
  if (dismissedId && dismissedId === announcement.id) return null;

  const bg = sanitizeHexColor(announcement.backgroundColor, '#141414');
  const fg = sanitizeHexColor(announcement.textColor, '#C5A059');

  const handleDismiss = () => {
    setDismissedId(announcement.id);
    try {
      window.localStorage.setItem(DISMISSED_ANNOUNCEMENT_KEY, announcement.id);
    } catch {
      // ignore
    }
  };

  return (
    <div
      role="region"
      aria-label="Store announcement"
      data-announcement-id={announcement.id}
      style={{ backgroundColor: bg, color: fg }}
      className="theme-keep-dark relative border-b border-white/10 py-2 pl-4 pr-11 text-center text-xs tracking-wide transition-colors"
    >
      <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
        <span>{announcement.text}</span>
        {announcement.promoMessage ? (
          <span className="opacity-85">· {announcement.promoMessage}</span>
        ) : null}
        {announcement.promoCode ? (
          <span className="font-mono text-[11px] font-semibold px-2 py-0.5 border border-current/40 rounded-sm">
            CODE: {announcement.promoCode}
          </span>
        ) : null}
      </div>

      <button
        type="button"
        onClick={handleDismiss}
        aria-label="Dismiss announcement"
        className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded-sm opacity-80 hover:opacity-100 hover:bg-white/10 transition-opacity"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
