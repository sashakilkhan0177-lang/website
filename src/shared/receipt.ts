import { formatBDT } from './commerce';
import type { OrderComboSummary, OrderItem, StoreSettings } from './types';

export interface VirtualReceiptInput {
  orderNumber: string;
  trackingCode: string;
  createdAt: string;
  status: string;
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  destination: string;
  deliveryZone: string;
  courierName: string;
  paymentMethod: string;
  paymentStatus: string;
  paymentReference?: string;
  items: OrderItem[];
  comboDetails?: OrderComboSummary[];
  subtotal: number;
  discountAmount: number;
  couponCode?: string | null;
  deliveryCharge: number;
  totalAmount: number;
}

export function escapeReceiptHtml(input: unknown): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getReceiptFilename(orderNumber: string): string {
  const safe = orderNumber.replace(/[^a-zA-Z0-9_-]/g, '') || 'ORDER';
  return `Brelvano-Receipt-${safe}.html`;
}

export function formatReceiptDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function renderVirtualReceiptHtml(
  receipt: VirtualReceiptInput,
  settings: Pick<StoreSettings, 'storeEmail' | 'storePhone' | 'storeAddress'>,
): string {
  const safeOrder = escapeReceiptHtml(receipt.orderNumber);
  const safeTracking = escapeReceiptHtml(receipt.trackingCode);
  const safeDate = escapeReceiptHtml(formatReceiptDate(receipt.createdAt));
  const safeStatus = escapeReceiptHtml(receipt.status);
  const safeCustomer = escapeReceiptHtml(receipt.customerName || 'Brelvano Client');
  const safeEmail = escapeReceiptHtml(receipt.customerEmail || '');
  const safePhone = escapeReceiptHtml(receipt.customerPhone || '');
  const safeDest = escapeReceiptHtml(receipt.destination);
  const safeZone = escapeReceiptHtml(receipt.deliveryZone);
  const safeCourier = escapeReceiptHtml(receipt.courierName);
  const safePayMethod = escapeReceiptHtml(receipt.paymentMethod);
  const safePayStatus = escapeReceiptHtml(receipt.paymentStatus);
  const safePayRef = escapeReceiptHtml(receipt.paymentReference || '');
  const safeStoreEmail = escapeReceiptHtml(settings.storeEmail);
  const safeStorePhone = escapeReceiptHtml(settings.storePhone);
  const safeStoreAddress = escapeReceiptHtml(settings.storeAddress);

  const regularItems = receipt.items.filter((i) => i.itemType !== 'combo');
  const comboRows = (receipt.comboDetails || [])
    .map(
      (combo) => `
      <tr>
        <td style="padding:12px 10px;border-bottom:1px solid #262626;color:#f5f5f5;">
          <div style="font-weight:600;font-size:13px;">[Bundle] ${escapeReceiptHtml(combo.comboName)}</div>
          <div style="font-size:11px;color:#a3a3a3;margin-top:2px;">${combo.components
            .map((c) => `${escapeReceiptHtml(c.productName)} (${escapeReceiptHtml(c.color)}/${escapeReceiptHtml(c.size)}) ×${c.totalQuantity}`)
            .join(' · ')}</div>
        </td>
        <td style="padding:12px 10px;border-bottom:1px solid #262626;text-align:center;font-family:monospace;color:#e5e5e5;">${Number(combo.quantity) || 1}</td>
        <td style="padding:12px 10px;border-bottom:1px solid #262626;text-align:right;font-family:monospace;color:#d4d4d4;">${escapeReceiptHtml(formatBDT(combo.discountedPrice))}</td>
        <td style="padding:12px 10px;border-bottom:1px solid #262626;text-align:right;font-family:monospace;font-weight:600;color:#ffffff;">${escapeReceiptHtml(formatBDT(combo.lineTotal))}</td>
      </tr>`,
    )
    .join('');

  const itemRows =
    regularItems
      .map(
        (item) => `
      <tr>
        <td style="padding:12px 10px;border-bottom:1px solid #262626;color:#f5f5f5;">
          <div style="font-weight:600;font-size:13px;">${escapeReceiptHtml(item.productName)}</div>
          <div style="font-size:11px;color:#a3a3a3;margin-top:2px;">${escapeReceiptHtml(item.color)} / ${escapeReceiptHtml(item.size)} · SKU: ${escapeReceiptHtml(item.sku)}</div>
        </td>
        <td style="padding:12px 10px;border-bottom:1px solid #262626;text-align:center;font-family:monospace;color:#e5e5e5;">${Number(item.quantity) || 1}</td>
        <td style="padding:12px 10px;border-bottom:1px solid #262626;text-align:right;font-family:monospace;color:#d4d4d4;">${escapeReceiptHtml(formatBDT(item.unitPrice))}</td>
        <td style="padding:12px 10px;border-bottom:1px solid #262626;text-align:right;font-family:monospace;font-weight:600;color:#ffffff;">${escapeReceiptHtml(formatBDT(item.lineTotal))}</td>
      </tr>`,
      )
      .join('') + comboRows;

  const discountRow =
    receipt.discountAmount > 0
      ? `<tr>
          <td style="padding:6px 0;color:#34d399;font-size:13px;">Promo Discount${receipt.couponCode ? ` (${escapeReceiptHtml(receipt.couponCode)})` : ''}</td>
          <td style="padding:6px 0;text-align:right;font-family:monospace;color:#34d399;font-size:13px;">-${escapeReceiptHtml(formatBDT(receipt.discountAmount))}</td>
        </tr>`
      : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Brelvano Virtual Payment Receipt — ${safeOrder}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 32px 16px; background: #0B0B0B; color: #F5F5F5; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    .sheet { max-width: 740px; margin: 0 auto; background: #141414; border: 1px solid rgba(212,175,55,0.45); border-radius: 4px; overflow: hidden; }
    .header { padding: 28px 32px; background: #0B0B0B; border-bottom: 1px solid rgba(255,255,255,0.1); display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
    .brand { font-size: 24px; letter-spacing: 0.14em; font-weight: 700; color: #FFFFFF; margin: 0; }
    .tagline { font-size: 11px; letter-spacing: 0.22em; color: #D4AF37; text-transform: uppercase; margin: 4px 0 0; }
    .badge { display: inline-block; padding: 5px 10px; border: 1px solid rgba(212,175,55,0.6); color: #D4AF37; font-size: 11px; font-weight: 600; letter-spacing: 0.12em; text-transform: uppercase; border-radius: 2px; }
    .section { padding: 24px 32px; }
    .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
    .label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.1em; color: #9ca3af; margin: 0 0 4px; }
    .val { font-size: 13px; color: #ffffff; margin: 0; line-height: 1.5; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #C5A059; padding: 10px; border-bottom: 1px solid rgba(255,255,255,0.15); }
    .totals { max-width: 320px; margin-left: auto; margin-top: 20px; }
    .footer { padding: 20px 32px; background: #0B0B0B; border-top: 1px solid rgba(255,255,255,0.1); font-size: 11px; color: #9ca3af; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 10px; }
    .print-bar { max-width: 740px; margin: 0 auto 14px; display: flex; justify-content: flex-end; gap: 8px; }
    .print-btn { background: #D4AF37; color: #0B0B0B; border: none; padding: 9px 16px; font-size: 12px; font-weight: 600; border-radius: 2px; cursor: pointer; }
    @media print {
      body { background: #FFFFFF; color: #111111; padding: 0; }
      .print-bar { display: none; }
      .sheet { border: 1px solid #d4d4d4; background: #FFFFFF; color: #111111; max-width: 100%; }
      .header, .footer { background: #F9FAFB; color: #111111; border-color: #e5e7eb; }
      .brand, .val, td { color: #111111 !important; }
      .tagline, th { color: #8a6d1c !important; }
    }
    @media (max-width: 600px) {
      .grid { grid-template-columns: 1fr; }
      .header, .section, .footer { padding: 20px; }
    }
  </style>
</head>
<body>
  <div class="print-bar">
    <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
  </div>
  <div class="sheet">
    <div class="header">
      <div>
        <h1 class="brand">BRELVANO</h1>
        <p class="tagline">Wear Better. Live Bolder.</p>
      </div>
      <div style="text-align:right;">
        <span class="badge">Virtual Payment Receipt</span>
        <p class="val mono" style="margin-top:8px;color:#D4AF37;font-weight:700;">${safeOrder}</p>
        <p style="font-size:11px;color:#9ca3af;margin:2px 0 0;">Issued: ${safeDate}</p>
      </div>
    </div>

    <div class="section" style="border-bottom:1px solid rgba(255,255,255,0.08);">
      <div class="grid">
        <div>
          <p class="label">Billed &amp; Shipped To</p>
          <p class="val" style="font-weight:600;">${safeCustomer}</p>
          ${safeEmail ? `<p class="val" style="color:#d4d4d4;">${safeEmail}</p>` : ''}
          ${safePhone ? `<p class="val mono" style="color:#d4d4d4;">${safePhone}</p>` : ''}
          <p class="val" style="color:#a3a3a3;margin-top:4px;">${safeDest}</p>
        </div>
        <div>
          <p class="label">Payment &amp; Dispatch Details</p>
          <p class="val">Payment Method: <strong>${safePayMethod}</strong> (${safePayStatus})</p>
          ${safePayRef ? `<p class="val mono" style="color:#D4AF37;">Ref: ${safePayRef}</p>` : ''}
          <p class="val">Order Status: <strong>${safeStatus}</strong></p>
          <p class="val">Courier: ${safeCourier} · ${safeZone}</p>
          <p class="val mono" style="color:#a3a3a3;">Tracking: ${safeTracking}</p>
        </div>
      </div>
    </div>

    <div class="section">
      <p class="label">Order Summary</p>
      <table>
        <thead>
          <tr>
            <th>Item</th>
            <th style="text-align:center;">Qty</th>
            <th style="text-align:right;">Unit Price</th>
            <th style="text-align:right;">Line Total</th>
          </tr>
        </thead>
        <tbody>
          ${itemRows}
        </tbody>
      </table>

      <table class="totals">
        <tbody>
          <tr>
            <td style="padding:6px 0;color:#d4d4d4;font-size:13px;">Subtotal</td>
            <td style="padding:6px 0;text-align:right;font-family:monospace;color:#ffffff;font-size:13px;">${escapeReceiptHtml(formatBDT(receipt.subtotal))}</td>
          </tr>
          ${discountRow}
          <tr>
            <td style="padding:6px 0;color:#d4d4d4;font-size:13px;">Delivery (${safeZone})</td>
            <td style="padding:6px 0;text-align:right;font-family:monospace;color:#ffffff;font-size:13px;">${receipt.deliveryCharge > 0 ? escapeReceiptHtml(formatBDT(receipt.deliveryCharge)) : 'Free (৳0)'}</td>
          </tr>
          <tr>
            <td style="padding:12px 0 0;border-top:1px solid rgba(255,255,255,0.15);font-weight:700;font-size:15px;color:#ffffff;">Total Payable</td>
            <td style="padding:12px 0 0;border-top:1px solid rgba(255,255,255,0.15);text-align:right;font-family:monospace;font-weight:700;font-size:16px;color:#D4AF37;">${escapeReceiptHtml(formatBDT(receipt.totalAmount))}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="footer">
      <div>
        <strong>Brelvano Official</strong> · ${safeStoreAddress}
      </div>
      <div>
        ${safeStorePhone} · ${safeStoreEmail}
      </div>
    </div>
  </div>
</body>
</html>`;
}

export function downloadVirtualReceipt(
  receipt: VirtualReceiptInput,
  settings: Pick<StoreSettings, 'storeEmail' | 'storePhone' | 'storeAddress'>,
): void {
  const html = renderVirtualReceiptHtml(receipt, settings);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = getReceiptFilename(receipt.orderNumber);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function printVirtualReceipt(
  receipt: VirtualReceiptInput,
  settings: Pick<StoreSettings, 'storeEmail' | 'storePhone' | 'storeAddress'>,
): void {
  const html = renderVirtualReceiptHtml(receipt, settings);
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    downloadVirtualReceipt(receipt, settings);
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  window.setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      window.setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1500);
    }
  }, 150);
}
