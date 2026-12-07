import { useEffect } from 'react';
import { Download, Printer, ReceiptText, ShieldCheck, X } from 'lucide-react';
import { formatBDT } from '../../shared/commerce';
import {
  downloadVirtualReceipt,
  formatReceiptDate,
  printVirtualReceipt,
  type VirtualReceiptInput,
} from '../../shared/receipt';
import type { StoreSettings } from '../../shared/types';

interface VirtualReceiptModalProps {
  receipt: VirtualReceiptInput | null;
  settings: StoreSettings;
  onClose: () => void;
}

export function VirtualReceiptModal({
  receipt,
  settings,
  onClose,
}: VirtualReceiptModalProps) {
  useEffect(() => {
    if (!receipt) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [receipt, onClose]);

  if (!receipt) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Virtual payment receipt ${receipt.orderNumber}`}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-[#141414] border border-[#D4AF37]/50 rounded-sm max-w-2xl w-full max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="bg-[#0B0B0B] border-b border-white/10 p-5 sm:p-6 flex items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 text-[#D4AF37] text-xs uppercase tracking-widest font-semibold">
              <ReceiptText className="w-4 h-4" />
              <span>Virtual Payment Receipt</span>
            </div>
            <h2 className="font-display text-2xl font-semibold text-white mt-1">
              Brelvano Official Invoice
            </h2>
            <p className="text-xs text-neutral-400 mt-0.5">
              Issued {formatReceiptDate(receipt.createdAt)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close virtual receipt"
            className="p-1.5 text-neutral-400 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Receipt Body */}
        <div className="p-5 sm:p-6 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#0B0B0B] border border-white/10 p-4 rounded-sm text-xs">
            <div className="space-y-1">
              <p className="text-[#C5A059] uppercase tracking-wider text-[11px]">Billed &amp; Shipped To</p>
              <p className="text-white font-semibold text-sm">{receipt.customerName || 'Brelvano Client'}</p>
              {receipt.customerEmail && <p className="text-neutral-300">{receipt.customerEmail}</p>}
              {receipt.customerPhone && <p className="font-mono text-neutral-300">{receipt.customerPhone}</p>}
              <p className="text-neutral-400">{receipt.destination}</p>
            </div>
            <div className="space-y-1">
              <p className="text-[#C5A059] uppercase tracking-wider text-[11px]">Payment &amp; Dispatch</p>
              <p className="text-neutral-300">
                Order #: <span className="font-mono text-[#D4AF37] font-semibold">{receipt.orderNumber}</span>
              </p>
              <p className="text-neutral-300">
                Tracking: <span className="font-mono text-white">{receipt.trackingCode}</span>
              </p>
              <p className="text-neutral-300">
                Payment: <span className="text-white font-medium">{receipt.paymentMethod}</span> ({receipt.paymentStatus})
              </p>
              {receipt.paymentReference && (
                <p className="text-neutral-300">
                  Reference: <span className="font-mono text-[#D4AF37]">{receipt.paymentReference}</span>
                </p>
              )}
              <p className="text-neutral-400">
                Courier: {receipt.courierName} · {receipt.deliveryZone}
              </p>
            </div>
          </div>

          {/* Items */}
          <div className="space-y-2.5">
            <p className="text-xs text-[#C5A059] uppercase tracking-wider">Items Purchased</p>
            <div className="divide-y divide-white/10 border-y border-white/10">
              {receipt.items.map((item) => (
                <div key={item.variantId} className="py-3 flex items-center justify-between gap-4 text-xs sm:text-sm">
                  <div className="min-w-0">
                    <p className="text-white font-medium truncate">{item.productName}</p>
                    <p className="text-xs text-neutral-400">
                      {item.color} / {item.size} × {item.quantity} · <span className="font-mono">{item.sku}</span>
                    </p>
                  </div>
                  <span className="font-mono text-white font-semibold tabular-nums shrink-0">
                    {formatBDT(item.lineTotal)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Totals */}
          <div className="space-y-2 text-xs sm:text-sm max-w-xs ml-auto">
            <div className="flex justify-between text-neutral-300">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums">{formatBDT(receipt.subtotal)}</span>
            </div>
            {receipt.discountAmount > 0 && (
              <div className="flex justify-between text-emerald-400">
                <span>Discount {receipt.couponCode ? `(${receipt.couponCode})` : ''}</span>
                <span className="font-mono tabular-nums">-{formatBDT(receipt.discountAmount)}</span>
              </div>
            )}
            <div className="flex justify-between text-neutral-300">
              <span>Delivery ({receipt.deliveryZone})</span>
              <span className="font-mono tabular-nums">
                {receipt.deliveryCharge > 0 ? formatBDT(receipt.deliveryCharge) : 'Free'}
              </span>
            </div>
            <div className="pt-2.5 border-t border-white/10 flex justify-between text-base font-semibold text-white">
              <span>Total Payable</span>
              <span className="font-mono text-[#D4AF37] tabular-nums">{formatBDT(receipt.totalAmount)}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-neutral-400 pt-2 border-t border-white/10">
            <ShieldCheck className="w-4 h-4 text-[#D4AF37] shrink-0" />
            <span>
              Official Brelvano Digital Receipt · {settings.storeAddress} · {settings.storePhone}
            </span>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => printVirtualReceipt(receipt, settings)}
              className="inline-flex items-center gap-2 px-4 py-2.5 border border-white/15 hover:border-[#D4AF37] text-xs font-medium text-white rounded-sm transition-colors"
            >
              <Printer className="w-4 h-4 text-[#D4AF37]" />
              <span>Print / Save PDF</span>
            </button>
            <button
              type="button"
              onClick={() => downloadVirtualReceipt(receipt, settings)}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>Download Receipt</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
