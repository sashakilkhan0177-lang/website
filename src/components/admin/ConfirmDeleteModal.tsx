import { useEffect, useId } from 'react';
import { AlertTriangle, Trash2, X } from 'lucide-react';

interface ConfirmDeleteModalProps {
  open: boolean;
  title?: string;
  itemName: string;
  itemMeta?: string;
  description?: string;
  confirmLabel?: string;
  deleting?: boolean;
  errorMsg?: string;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}

export function ConfirmDeleteModal({
  open,
  title = 'Confirm Removal',
  itemName,
  itemMeta,
  description = 'This action permanently removes the selected item. Do you want to continue?',
  confirmLabel = 'Confirm Delete',
  deleting = false,
  errorMsg = '',
  onCancel,
  onConfirm,
}: ConfirmDeleteModalProps) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deleting) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, deleting, onCancel]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !deleting) {
          onCancel();
        }
      }}
    >
      <div className="w-full max-w-md bg-[#141414] border border-[#D4AF37]/40 rounded-sm p-6 space-y-4 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-sm bg-red-500/10 border border-red-500/30 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4 text-red-400" />
            </div>
            <div>
              <h3 id={titleId} className="font-display text-base font-semibold text-white">
                {title}
              </h3>
              <p className="text-[11px] text-[#C5A059] uppercase tracking-wider">
                Brelvano Admin Verification
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={deleting}
            onClick={onCancel}
            aria-label="Close confirmation popup"
            className="p-1 text-neutral-400 hover:text-white disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="bg-[#0B0B0B] border border-white/10 p-3.5 rounded-sm space-y-1">
          <p className="text-xs font-medium text-white break-words">{itemName}</p>
          {itemMeta && <p className="text-[11px] font-mono text-neutral-400 break-words">{itemMeta}</p>}
        </div>

        <p className="text-xs text-neutral-300 leading-relaxed">{description}</p>

        {errorMsg && (
          <p className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 px-3 py-2 rounded-sm">
            {errorMsg}
          </p>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-white/10">
          <button
            type="button"
            disabled={deleting}
            onClick={onCancel}
            className="px-4 py-2 border border-white/15 hover:border-white/30 text-xs text-neutral-300 hover:text-white rounded-sm disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={() => void onConfirm()}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-red-600 hover:bg-red-500 text-white text-xs font-semibold rounded-sm transition-colors disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{deleting ? 'Removing...' : confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
