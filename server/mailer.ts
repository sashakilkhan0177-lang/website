import { Resend } from 'resend';
import { getServerConfig } from '../config/env';
import type { Order, OrderStatus, StoreSettings } from '../src/shared/types';

export interface DispatchedEmailResult {
  provider: 'resend';
  sent: boolean;
  status: 'Dispatched' | 'Failed' | 'Logged';
  messageId?: string;
  error?: string;
  from: string;
  recipient: string;
  subject: string;
  textBody: string;
  htmlBody: string;
  sentAt: string;
}

export interface ResendEmailSenderLike {
  emails: {
    send: (payload: {
      from: string;
      to: string | string[];
      subject: string;
      html: string;
      text: string;
      replyTo?: string;
      tags?: Array<{ name: string; value: string }>;
    }) => Promise<{ data: { id: string } | null; error: { message: string; name?: string } | null }>;
  };
}

export interface MailerRuntimeOptions {
  apiKey?: string;
  fromEmail?: string;
  adminEmail?: string;
  client?: ResendEmailSenderLike;
}

export type AdminAlertPayload =
  | {
      type: 'new_order';
      order: Order;
    }
  | {
      type: 'low_stock';
      productName: string;
      sku: string;
      color: string;
      size: string;
      remainingStock: number;
    }
  | {
      type: 'delivery_confirmed';
      order: Order;
    }
  | {
      type: 'new_customer';
      customerName: string;
      customerEmail: string;
      customerPhone: string;
    };

export function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function resolveResendSender(settings: StoreSettings, overrideFrom?: string): string {
  const raw = (overrideFrom ?? getServerConfig().email.resendFromEmail).trim();
  const safeBrand = settings.brandName.replace(/[\r\n<>"]/g, '').trim() || 'Brelvano';
  if (!raw) {
    return `${safeBrand} <onboarding@resend.dev>`;
  }
  if (raw.includes('<') && raw.includes('>')) {
    return raw.replace(/[\r\n]/g, '');
  }
  return `${safeBrand} <${raw.replace(/[\r\n]/g, '')}>`;
}

export function resolveAdminRecipient(settings: StoreSettings, overrideAdmin?: string): string {
  const raw = (overrideAdmin ?? getServerConfig().email.adminNotificationEmail).trim();
  return raw || settings.storeEmail;
}

function wrapBrandedHtml(
  settings: StoreSettings,
  heading: string,
  eyebrow: string,
  bodyHtml: string,
  cta?: { label: string; url: string },
): string {
  const brand = escapeHtml(settings.brandName);
  const tagline = escapeHtml(settings.tagline);
  const address = escapeHtml(settings.storeAddress);
  const phone = escapeHtml(settings.storePhone);
  const email = escapeHtml(settings.storeEmail);

  const ctaBlock = cta
    ? `<div style="margin:24px 0;">
        <a href="${escapeHtml(cta.url)}" style="display:inline-block;background-color:#D4AF37;color:#0B0B0B;text-decoration:none;font-weight:600;font-size:13px;padding:12px 20px;border-radius:2px;">
          ${escapeHtml(cta.label)}
        </a>
      </div>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:24px;background-color:#0B0B0B;color:#FFFFFF;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="max-width:580px;margin:0 auto;background-color:#141414;border:1px solid rgba(212,175,55,0.4);padding:28px;border-radius:4px;">
    <div style="border-bottom:1px solid #262626;padding-bottom:16px;margin-bottom:20px;">
      <div style="color:#D4AF37;font-size:11px;letter-spacing:2px;text-transform:uppercase;">${brand} · ${escapeHtml(eyebrow)}</div>
      <h1 style="margin:8px 0 0;font-size:22px;color:#FFFFFF;font-weight:600;">${escapeHtml(heading)}</h1>
    </div>
    ${bodyHtml}
    ${ctaBlock}
    <p style="color:#737373;font-size:12px;margin-top:24px;border-top:1px solid #262626;padding-top:14px;line-height:1.5;">
      ${brand} — ${tagline}<br/>
      ${address}<br/>
      Phone / WhatsApp: ${phone} · Email: ${email}
    </p>
  </div>
</body>
</html>`;
}

function buildOrderItemsHtml(order: Order): string {
  const rows = order.items
    .map(
      (i) =>
        `<tr>
          <td style="padding:8px 0;border-bottom:1px solid #262626;color:#f5f5f5;">
            ${escapeHtml(i.productName)} <span style="color:#a3a3a3;">(${escapeHtml(i.color)} / ${escapeHtml(i.size)}) × ${i.quantity}</span>
          </td>
          <td style="padding:8px 0;border-bottom:1px solid #262626;color:#D4AF37;text-align:right;font-family:monospace;">
            ৳${i.lineTotal.toLocaleString()}
          </td>
        </tr>`,
    )
    .join('');

  const discountRow =
    order.discountAmount > 0
      ? `<tr>
          <td style="padding:8px 0;color:#34d399;">Discount${order.couponCode ? ` (${escapeHtml(order.couponCode)})` : ''}</td>
          <td style="padding:8px 0;color:#34d399;text-align:right;font-family:monospace;">-৳${order.discountAmount.toLocaleString()}</td>
        </tr>`
      : '';

  return `<table style="width:100%;border-collapse:collapse;margin:18px 0;font-size:13px;">
    ${rows}
    ${discountRow}
    <tr>
      <td style="padding:8px 0;color:#a3a3a3;">Delivery (${escapeHtml(order.deliveryZone)})</td>
      <td style="padding:8px 0;color:#f5f5f5;text-align:right;font-family:monospace;">৳${order.deliveryCharge.toLocaleString()}</td>
    </tr>
    <tr>
      <td style="padding:10px 0;color:#FFFFFF;font-weight:bold;">Total (${escapeHtml(order.paymentMethod)})</td>
      <td style="padding:10px 0;color:#D4AF37;font-weight:bold;text-align:right;font-family:monospace;">৳${order.totalAmount.toLocaleString()}</td>
    </tr>
  </table>`;
}

function buildOrderItemsText(order: Order): string {
  return order.items
    .map(
      (i) =>
        `• ${i.productName} (${i.color} / ${i.size}) × ${i.quantity} — ৳${i.lineTotal.toLocaleString()}`,
    )
    .join('\n');
}

async function dispatchResendEmail(
  params: {
    recipient: string;
    subject: string;
    textBody: string;
    htmlBody: string;
    tag: string;
    settings: StoreSettings;
  },
  options?: MailerRuntimeOptions,
): Promise<DispatchedEmailResult> {
  const sentAt = new Date().toISOString();
  const from = resolveResendSender(params.settings, options?.fromEmail);
  const apiKey = (options?.apiKey ?? getServerConfig().email.resendApiKey).trim();
  const recipient = params.recipient.trim();

  if (!recipient || !recipient.includes('@')) {
    const errMsg = 'Invalid recipient email address.';
    console.warn(`[Brelvano Resend] Skipped "${params.tag}" email: ${errMsg}`);
    return {
      provider: 'resend',
      sent: false,
      status: 'Failed',
      error: errMsg,
      from,
      recipient,
      subject: params.subject,
      textBody: params.textBody,
      htmlBody: params.htmlBody,
      sentAt,
    };
  }

  if (!options?.client && !apiKey) {
    const notice = 'RESEND_API_KEY is not configured in server environment; email logged locally.';
    console.info(`[Brelvano Resend] [${params.tag}] ${notice} (to: ${recipient})`);
    return {
      provider: 'resend',
      sent: false,
      status: 'Logged',
      error: notice,
      from,
      recipient,
      subject: params.subject,
      textBody: params.textBody,
      htmlBody: params.htmlBody,
      sentAt,
    };
  }

  try {
    // Lazily instantiate per request for full Vercel Serverless compatibility (no persistent connections)
    const client: ResendEmailSenderLike = options?.client ?? new Resend(apiKey);
    const { data, error } = await client.emails.send({
      from,
      to: recipient,
      replyTo: params.settings.storeEmail,
      subject: params.subject,
      text: params.textBody,
      html: params.htmlBody,
      tags: [{ name: 'category', value: params.tag.replace(/[^a-zA-Z0-9_-]/g, '_') }],
    });

    if (error || !data?.id) {
      const errMsg = error?.message || 'Resend API did not return a delivery message ID.';
      console.error(`[Brelvano Resend] Delivery failed [${params.tag}] to ${recipient}: ${errMsg}`);
      return {
        provider: 'resend',
        sent: false,
        status: 'Failed',
        error: errMsg,
        from,
        recipient,
        subject: params.subject,
        textBody: params.textBody,
        htmlBody: params.htmlBody,
        sentAt,
      };
    }

    console.info(`[Brelvano Resend] Dispatched [${params.tag}] to ${recipient} (id: ${data.id})`);
    return {
      provider: 'resend',
      sent: true,
      status: 'Dispatched',
      messageId: data.id,
      from,
      recipient,
      subject: params.subject,
      textBody: params.textBody,
      htmlBody: params.htmlBody,
      sentAt,
    };
  } catch (err) {
    const errMsg = (err as Error).message || 'Unexpected Resend transport error.';
    console.error(`[Brelvano Resend] Exception [${params.tag}] to ${recipient}: ${errMsg}`);
    return {
      provider: 'resend',
      sent: false,
      status: 'Failed',
      error: errMsg,
      from,
      recipient,
      subject: params.subject,
      textBody: params.textBody,
      htmlBody: params.htmlBody,
      sentAt,
    };
  }
}

// 1. Customer Registration Welcome Email
export async function sendWelcomeEmail(
  user: { name: string; email: string },
  settings: StoreSettings,
  baseUrl: string,
  options?: MailerRuntimeOptions,
): Promise<DispatchedEmailResult> {
  const accountUrl = `${baseUrl}/account`;
  const shopUrl = `${baseUrl}/shop`;
  const subject = `Welcome to ${settings.brandName} — Your Atelier Account Is Active`;

  const textBody = [
    `Dear ${user.name},`,
    '',
    `Welcome to ${settings.brandName}. Your customer account is now active.`,
    '',
    `With your ${settings.brandName} account you can:`,
    `• Track orders live from acceptance through delivery`,
    `• Save your favourite luxury pieces to your personal wishlist`,
    `• Unlock verified 1–5 star ratings and reviews once your deliveries arrive`,
    '',
    `Explore the latest collection: ${shopUrl}`,
    `Visit your account: ${accountUrl}`,
    '',
    `Warm regards,`,
    `${settings.brandName} — ${settings.tagline}`,
  ].join('\n');

  const bodyHtml = `
    <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">Dear <strong>${escapeHtml(user.name)}</strong>,</p>
    <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">
      Welcome to <strong style="color:#D4AF37;">${escapeHtml(settings.brandName)}</strong>. Your personal client account is now active and ready for seamless checkout, saved wishlists, and live order tracking.
    </p>
    <ul style="color:#d4d4d4;font-size:13px;line-height:1.8;padding-left:18px;margin:16px 0;">
      <li>Track every dispatch in real time from our Dhaka atelier</li>
      <li>Sync your saved wishlist across sessions</li>
      <li>Rate &amp; review your delivered purchases directly from your account</li>
    </ul>`;

  const htmlBody = wrapBrandedHtml(settings, `Welcome to ${settings.brandName}`, 'Client Account', bodyHtml, {
    label: 'Explore the Collection',
    url: shopUrl,
  });

  return dispatchResendEmail(
    {
      recipient: user.email,
      subject,
      textBody,
      htmlBody,
      tag: 'customer_registration',
      settings,
    },
    options,
  );
}

// 2. Order Confirmation Email (Customer)
export async function sendOrderConfirmationEmail(
  order: Order,
  settings: StoreSettings,
  baseUrl: string,
  options?: MailerRuntimeOptions & { deliveryConfirmToken?: string },
): Promise<DispatchedEmailResult> {
  const tokenQuery = options?.deliveryConfirmToken
    ? `&token=${encodeURIComponent(options.deliveryConfirmToken)}`
    : '';
  const trackUrl = `${baseUrl}/track-order?order=${encodeURIComponent(order.orderNumber)}${tokenQuery}`;
  const subject = `Order ${order.orderNumber} Confirmed — ${settings.brandName}`;

  const textBody = [
    `Dear ${order.customerName},`,
    '',
    `Thank you for your order with ${settings.brandName}! We have received order ${order.orderNumber}.`,
    '',
    `Order Summary:`,
    buildOrderItemsText(order),
    order.discountAmount > 0 ? `Discount: -৳${order.discountAmount.toLocaleString()}` : null,
    `Delivery Charge (${order.deliveryZone}): ৳${order.deliveryCharge.toLocaleString()}`,
    `Total Payable (${order.paymentMethod}): ৳${order.totalAmount.toLocaleString()}`,
    `Courier: ${order.courierName} (Tracking: ${order.trackingCode})`,
    `Shipping Address: ${order.shippingAddress.streetAddress}, ${order.shippingAddress.area}, ${order.shippingAddress.district}`,
    '',
    `Track your order live:`,
    trackUrl,
    '',
    `Warm regards,`,
    `${settings.brandName} — ${settings.tagline}`,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');

  const bodyHtml = `
    <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">Dear <strong>${escapeHtml(order.customerName)}</strong>,</p>
    <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">
      Thank you for choosing <strong style="color:#D4AF37;">${escapeHtml(settings.brandName)}</strong>. We have received your order <strong style="color:#D4AF37;">${escapeHtml(order.orderNumber)}</strong> and our atelier team is preparing it for review.
    </p>
    ${buildOrderItemsHtml(order)}
    <p style="color:#a3a3a3;font-size:12px;line-height:1.6;">
      <strong>Shipping To:</strong> ${escapeHtml(order.shippingAddress.streetAddress)}, ${escapeHtml(order.shippingAddress.area)}, ${escapeHtml(order.shippingAddress.district)}<br/>
      <strong>Courier:</strong> ${escapeHtml(order.courierName)} · <strong>Tracking:</strong> <code>${escapeHtml(order.trackingCode)}</code>
    </p>`;

  const htmlBody = wrapBrandedHtml(
    settings,
    `Order ${order.orderNumber} Received`,
    'Order Confirmation',
    bodyHtml,
    { label: 'Track Your Order Live', url: trackUrl },
  );

  return dispatchResendEmail(
    {
      recipient: order.customerEmail,
      subject,
      textBody,
      htmlBody,
      tag: 'order_confirmation',
      settings,
    },
    options,
  );
}

// 3. Password Reset Email (Customer)
export async function sendPasswordResetEmail(
  user: { name: string; email: string },
  resetUrl: string,
  expiresMinutes: number,
  settings: StoreSettings,
  options?: MailerRuntimeOptions,
): Promise<DispatchedEmailResult> {
  const subject = `Reset Your ${settings.brandName} Password`;

  const textBody = [
    `Dear ${user.name},`,
    '',
    `We received a request to reset the password for your ${settings.brandName} account (${user.email}).`,
    '',
    `Use the secure one-time link below within ${expiresMinutes} minutes to set a new password:`,
    resetUrl,
    '',
    `If you did not request a password reset, you can safely ignore this email—your password will remain unchanged.`,
    '',
    `${settings.brandName} Security Team`,
  ].join('\n');

  const bodyHtml = `
    <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">Dear <strong>${escapeHtml(user.name)}</strong>,</p>
    <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">
      We received a request to reset the password for your ${escapeHtml(settings.brandName)} account. Click the button below to choose a new password. This secure link expires in <strong>${expiresMinutes} minutes</strong> and can only be used once.
    </p>
    <p style="color:#a3a3a3;font-size:12px;line-height:1.6;">
      If you did not request this change, please ignore this message—your account remains secure.
    </p>`;

  const htmlBody = wrapBrandedHtml(settings, 'Password Reset Request', 'Account Security', bodyHtml, {
    label: 'Set a New Password',
    url: resetUrl,
  });

  return dispatchResendEmail(
    {
      recipient: user.email,
      subject,
      textBody,
      htmlBody,
      tag: 'password_reset',
      settings,
    },
    options,
  );
}

// 4. Order Status Update Email (Confirmed, Processing, Shipped, Delivered, Cancelled, Returned, Refunded)
export async function sendOrderStatusEmail(
  order: Order,
  status: OrderStatus,
  settings: StoreSettings,
  baseUrl: string,
  note?: string,
  options?: MailerRuntimeOptions & { deliveryConfirmToken?: string },
): Promise<DispatchedEmailResult> {
  const tokenQuery =
    options?.deliveryConfirmToken &&
    ['Confirmed', 'Processing', 'Packed', 'Shipped', 'Out for Delivery'].includes(status)
      ? `&token=${encodeURIComponent(options.deliveryConfirmToken)}`
      : '';
  const trackUrl = `${baseUrl}/track-order?order=${encodeURIComponent(order.orderNumber)}${tokenQuery}`;
  const itemsLines = buildOrderItemsText(order);

  let subject = `Order ${order.orderNumber} Status Updated: ${status} — ${settings.brandName}`;
  let heading = `Order ${order.orderNumber} · ${status}`;
  let leadHtml = `Your ${escapeHtml(settings.brandName)} order <strong style="color:#D4AF37;">${escapeHtml(order.orderNumber)}</strong> has been updated to <strong>${escapeHtml(status)}</strong>.`;
  let ctaLabel = 'Track Your Order Live';
  let textLines: string[] = [];

  if (status === 'Delivered') {
    subject = `Order ${order.orderNumber} Delivered — Thank You & Rate Your ${settings.brandName} Purchase`;
    heading = `Order ${order.orderNumber} Delivered`;
    leadHtml = `Your ${escapeHtml(settings.brandName)} order <strong style="color:#D4AF37;">${escapeHtml(order.orderNumber)}</strong> has been successfully delivered. Your <strong>1–5 Star Rating &amp; Customer Comment</strong> option is now unlocked!`;
    ctaLabel = '★ Rate & Comment on Your Delivered Order';
    textLines = [
      `Dear ${order.customerName},`,
      '',
      `Great news! Your ${settings.brandName} order ${order.orderNumber} has been marked as DELIVERED.`,
      '',
      `Order Summary:`,
      itemsLines,
      `Delivery Charge (${order.deliveryZone}): ৳${order.deliveryCharge.toLocaleString()}`,
      `Total Paid (${order.paymentMethod}): ৳${order.totalAmount.toLocaleString()}`,
      `Courier: ${order.courierName} (Tracking: ${order.trackingCode})`,
      `Delivered To: ${order.shippingAddress.streetAddress}, ${order.shippingAddress.area}, ${order.shippingAddress.district}`,
      '',
      `★ Rate & Review Your Delivered Items:`,
      `Your star rating and comment option is now unlocked! Share your 1–5 star rating and feedback here:`,
      `${trackUrl}#rate-order`,
      '',
      `Warm regards,`,
      `${settings.brandName} — ${settings.tagline}`,
    ];
  } else if (status === 'Confirmed') {
    subject = `Order ${order.orderNumber} Accepted & Confirmed — ${settings.brandName}`;
    heading = `Order ${order.orderNumber} Accepted`;
    leadHtml = `Your order <strong style="color:#D4AF37;">${escapeHtml(order.orderNumber)}</strong> has been accepted by our atelier. Once your delivery arrives, you will be able to rate your items with stars and leave a verified review.`;
    textLines = [
      `Dear ${order.customerName},`,
      '',
      `Your ${settings.brandName} order ${order.orderNumber} has been accepted and confirmed.`,
      '',
      `Items:`,
      itemsLines,
      `Delivery Charge (${order.deliveryZone}): ৳${order.deliveryCharge.toLocaleString()}`,
      `Total Payable (${order.paymentMethod}): ৳${order.totalAmount.toLocaleString()}`,
      '',
      `Note: Once your order is delivered, the 1–5 star rating and review option will automatically unlock on your order tracking page:`,
      trackUrl,
      '',
      `${settings.brandName} — ${settings.tagline}`,
    ];
  } else if (status === 'Shipped') {
    subject = `Order ${order.orderNumber} Dispatched via ${order.courierName} — ${settings.brandName}`;
    heading = `Order ${order.orderNumber} Shipped`;
    leadHtml = `Your order <strong style="color:#D4AF37;">${escapeHtml(order.orderNumber)}</strong> is on the way via <strong>${escapeHtml(order.courierName)}</strong> (Tracking: <code>${escapeHtml(order.trackingCode)}</code>).`;
    textLines = [
      `Dear ${order.customerName},`,
      '',
      `Your ${settings.brandName} order ${order.orderNumber} has been dispatched via ${order.courierName} (Tracking: ${order.trackingCode}).`,
      '',
      `Track your delivery and confirm receipt here:`,
      trackUrl,
      '',
      `${settings.brandName} — ${settings.tagline}`,
    ];
  } else {
    textLines = [
      `Dear ${order.customerName},`,
      '',
      `Your ${settings.brandName} order ${order.orderNumber} status is now: ${status}.`,
      note ? `Note: ${note}` : null,
      '',
      `Order Total: ৳${order.totalAmount.toLocaleString()} (${order.paymentMethod})`,
      `Courier: ${order.courierName} (Tracking: ${order.trackingCode})`,
      '',
      `View live status: ${trackUrl}`,
      '',
      `${settings.brandName} — ${settings.tagline}`,
    ].filter((line): line is string => line !== null);
  }

  const noteHtml = note
    ? `<p style="color:#C5A059;font-size:13px;background:#0B0B0B;border:1px solid #262626;padding:10px 12px;border-radius:2px;">Note: ${escapeHtml(note)}</p>`
    : '';

  const bodyHtml = `
    <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">Dear <strong>${escapeHtml(order.customerName)}</strong>,</p>
    <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">${leadHtml}</p>
    ${noteHtml}
    ${buildOrderItemsHtml(order)}`;

  const htmlBody = wrapBrandedHtml(settings, heading, 'Order Update', bodyHtml, {
    label: ctaLabel,
    url: status === 'Delivered' ? `${trackUrl}#rate-order` : trackUrl,
  });

  return dispatchResendEmail(
    {
      recipient: order.customerEmail,
      subject,
      textBody: textLines.join('\n'),
      htmlBody,
      tag: `order_status_${status.toLowerCase().replace(/\s+/g, '_')}`,
      settings,
    },
    options,
  );
}

// 5. Admin Notification Emails (New Order, Low Stock, Delivery Confirmed, New Customer)
export async function sendAdminNotificationEmail(
  event: AdminAlertPayload,
  settings: StoreSettings,
  baseUrl: string,
  options?: MailerRuntimeOptions,
): Promise<DispatchedEmailResult> {
  const adminRecipient = resolveAdminRecipient(settings, options?.adminEmail);
  const adminUrl = `${baseUrl}/admin`;

  let subject = '';
  let heading = '';
  let textBody = '';
  let bodyHtml = '';
  let tag = 'admin_notification';

  if (event.type === 'new_order') {
    const { order } = event;
    tag = 'admin_new_order';
    subject = `[New Order] ${order.orderNumber} — ৳${order.totalAmount.toLocaleString()} (${order.customerName})`;
    heading = `New Order Received: ${order.orderNumber}`;
    textBody = [
      `New order placed on ${settings.brandName}.`,
      '',
      `Order #: ${order.orderNumber}`,
      `Customer: ${order.customerName} (${order.customerEmail} · ${order.customerPhone})`,
      `Payment: ${order.paymentMethod} (${order.paymentStatus})`,
      `Zone: ${order.deliveryZone}`,
      '',
      `Items:`,
      buildOrderItemsText(order),
      `Delivery Charge: ৳${order.deliveryCharge.toLocaleString()}`,
      `Order Total: ৳${order.totalAmount.toLocaleString()}`,
      '',
      `Manage in Admin Console: ${adminUrl}`,
    ].join('\n');

    bodyHtml = `
      <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">
        A new order <strong style="color:#D4AF37;">${escapeHtml(order.orderNumber)}</strong> has been placed by <strong>${escapeHtml(order.customerName)}</strong> (${escapeHtml(order.customerEmail)} · ${escapeHtml(order.customerPhone)}).
      </p>
      ${buildOrderItemsHtml(order)}
      <p style="color:#a3a3a3;font-size:12px;">
        Payment: <strong>${escapeHtml(order.paymentMethod)}</strong> (${escapeHtml(order.paymentStatus)}) · Zone: <strong>${escapeHtml(order.deliveryZone)}</strong>
      </p>`;
  } else if (event.type === 'low_stock') {
    tag = 'admin_low_stock';
    subject = `[Low Stock Alert] ${event.sku} — ${event.remainingStock} unit(s) remaining`;
    heading = `Low Stock Alert: ${event.sku}`;
    textBody = [
      `Inventory threshold reached on ${settings.brandName}.`,
      '',
      `Product: ${event.productName}`,
      `Variant: ${event.color} / ${event.size}`,
      `SKU: ${event.sku}`,
      `Remaining Stock: ${event.remainingStock} unit(s)`,
      '',
      `Restock via Admin Inventory: ${adminUrl}`,
    ].join('\n');

    bodyHtml = `
      <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">
        <strong>${escapeHtml(event.productName)}</strong> (${escapeHtml(event.color)} / ${escapeHtml(event.size)}, SKU: <code>${escapeHtml(event.sku)}</code>) is down to <strong style="color:#f59e0b;">${event.remainingStock} unit(s)</strong>.
      </p>`;
  } else if (event.type === 'delivery_confirmed') {
    const { order } = event;
    tag = 'admin_delivery_confirmed';
    subject = `[Delivery Confirmed] Order ${order.orderNumber} by ${order.customerName}`;
    heading = `Customer Confirmed Delivery: ${order.orderNumber}`;
    textBody = [
      `Customer ${order.customerName} (${order.customerEmail}) confirmed delivery receipt for order ${order.orderNumber}.`,
      `Order Total: ৳${order.totalAmount.toLocaleString()} (${order.paymentMethod})`,
      `Status is now Delivered and customer star rating & review access is unlocked.`,
      '',
      `View in Admin Console: ${adminUrl}`,
    ].join('\n');

    bodyHtml = `
      <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">
        <strong>${escapeHtml(order.customerName)}</strong> (${escapeHtml(order.customerEmail)}) confirmed receipt of order <strong style="color:#D4AF37;">${escapeHtml(order.orderNumber)}</strong> (৳${order.totalAmount.toLocaleString()}).
      </p>`;
  } else {
    tag = 'admin_new_customer';
    subject = `[New Customer] ${event.customerName} registered on ${settings.brandName}`;
    heading = `New Customer Registration`;
    textBody = [
      `A new customer account was created on ${settings.brandName}:`,
      `Name: ${event.customerName}`,
      `Email: ${event.customerEmail}`,
      `Phone: ${event.customerPhone}`,
      '',
      `View Customers in Admin Console: ${adminUrl}`,
    ].join('\n');

    bodyHtml = `
      <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">
        New client registered: <strong>${escapeHtml(event.customerName)}</strong> (${escapeHtml(event.customerEmail)} · ${escapeHtml(event.customerPhone)}).
      </p>`;
  }

  const htmlBody = wrapBrandedHtml(settings, heading, 'Admin Alert', bodyHtml, {
    label: 'Open Brelvano Admin Console',
    url: adminUrl,
  });

  return dispatchResendEmail(
    {
      recipient: adminRecipient,
      subject,
      textBody,
      htmlBody,
      tag,
      settings,
    },
    options,
  );
}

// 6. Admin Test Email Verification
export async function sendTestResendEmail(
  recipient: string,
  settings: StoreSettings,
  baseUrl: string,
  options?: MailerRuntimeOptions,
): Promise<DispatchedEmailResult> {
  const subject = `${settings.brandName} — Resend Email API Integration Test`;
  const textBody = [
    `This is a transactional email verification test from ${settings.brandName}.`,
    `Provider: Resend Official Node.js SDK`,
    `Sender: ${resolveResendSender(settings, options?.fromEmail)}`,
    `Timestamp: ${new Date().toISOString()}`,
    `Storefront URL: ${baseUrl}`,
  ].join('\n');

  const bodyHtml = `
    <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">
      Your <strong style="color:#D4AF37;">Resend Email API</strong> integration for <strong>${escapeHtml(settings.brandName)}</strong> is active and sending transactional emails cleanly.
    </p>
    <p style="color:#a3a3a3;font-size:12px;">
      Configured flows: Customer Registration · Order Confirmation · Password Reset · Order Status Updates · Admin Alerts
    </p>`;

  const htmlBody = wrapBrandedHtml(settings, 'Resend Integration Verified', 'System Test', bodyHtml, {
    label: 'Open Storefront',
    url: baseUrl,
  });

  return dispatchResendEmail(
    {
      recipient,
      subject,
      textBody,
      htmlBody,
      tag: 'admin_test_email',
      settings,
    },
    options,
  );
}
