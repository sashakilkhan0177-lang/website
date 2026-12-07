import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  escapeHtml,
  resolveResendSender,
  sendAdminNotificationEmail,
  sendOrderConfirmationEmail,
  sendOrderStatusEmail,
  sendPasswordResetEmail,
  sendTestResendEmail,
  sendWelcomeEmail,
  type ResendEmailSenderLike,
} from './mailer';
import type { Order, StoreSettings } from '../src/shared/types';

const mockSettings: StoreSettings = {
  brandName: 'Brelvano',
  tagline: 'Wear Better. Live Bolder.',
  storeEmail: 'brelvanofashion@gmail.com',
  storePhone: '+880 1812-102233',
  storeAddress: 'Purbo Rampura, Dhaka, Bangladesh, 1219',
  storeHours: 'Always open',
  currencySymbol: '৳',
  currencyCode: 'BDT',
  insideDhakaCharge: 80,
  outsideDhakaCharge: 150,
  freeShippingThreshold: 0,
  lowStockThreshold: 5,
  announcementBar: 'Luxury Collection',
  enabledPayments: {
    'Cash on Delivery': true,
    bKash: true,
    Nagad: true,
    Card: true,
  },
  analyticsConfig: {
    ga4MeasurementId: '',
    metaPixelId: '',
    tiktokPixelId: '',
    gscVerificationCode: '',
  },
  seoDefaults: {
    metaTitle: 'Brelvano',
    metaDescription: 'Luxury Fashion',
  },
  courierPartners: ['Steadfast Express'],
};

const mockOrder: Order = {
  id: 'ord-test1',
  orderNumber: 'BRV-999001',
  userId: 'usr-1',
  customerName: 'Arefin <script>alert(1)</script> Rahman',
  customerEmail: 'arefin@example.com',
  customerPhone: '+8801711000000',
  shippingAddress: {
    fullName: 'Arefin Rahman',
    phone: '+8801711000000',
    email: 'arefin@example.com',
    district: 'Dhaka',
    area: 'Banani',
    streetAddress: 'Road 11, House 4',
  },
  billingAddress: {
    fullName: 'Arefin Rahman',
    phone: '+8801711000000',
    email: 'arefin@example.com',
    district: 'Dhaka',
    area: 'Banani',
    streetAddress: 'Road 11, House 4',
  },
  items: [
    {
      productId: 'prod-1',
      productName: 'Obsidian Tailored Blazer',
      productSlug: 'obsidian-tailored-blazer',
      variantId: 'var-1',
      sku: 'BRV-BLZ-BLK-L',
      color: 'Obsidian Black',
      size: 'L',
      image: '/assets/test.jpg',
      quantity: 1,
      unitPrice: 12500,
      lineTotal: 12500,
    },
  ],
  subtotal: 12500,
  discountAmount: 0,
  couponCode: null,
  deliveryCharge: 80,
  totalAmount: 12580,
  paymentMethod: 'Cash on Delivery',
  paymentStatus: 'Unpaid',
  status: 'Confirmed',
  deliveryZone: 'Inside Dhaka',
  courierName: 'Steadfast Express',
  trackingCode: 'TRK-ABC123',
  sessionId: 'sess-1',
  firstTouchSource: 'Direct Traffic',
  lastTouchSource: 'Direct Traffic',
  createdAt: '2026-11-29T10:00:00.000Z',
  updatedAt: '2026-11-29T10:00:00.000Z',
  statusHistory: [{ status: 'New', timestamp: '2026-11-29T10:00:00.000Z', note: 'Placed' }],
};

function createMockResendClient(
  handler: Parameters<ResendEmailSenderLike['emails']['send']>[0] extends infer P
    ? (payload: P) => Promise<{ data: { id: string } | null; error: { message: string } | null }>
    : never,
): ResendEmailSenderLike {
  return {
    emails: {
      send: handler,
    },
  };
}

test('resolveResendSender formats verified sender address cleanly', () => {
  assert.equal(
    resolveResendSender(mockSettings, 'orders@brelvano.com'),
    'Brelvano <orders@brelvano.com>',
  );
  assert.equal(
    resolveResendSender(mockSettings, 'Brelvano Concierge <concierge@brelvano.com>'),
    'Brelvano Concierge <concierge@brelvano.com>',
  );
  assert.equal(resolveResendSender(mockSettings, ''), 'Brelvano <onboarding@resend.dev>');
});

test('escapeHtml neutralizes HTML and script injection in email templates', () => {
  assert.equal(
    escapeHtml('<img src=x onerror="alert(1)">'),
    '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;',
  );
});

test('all 5 transactional flows dispatch via Resend client with escaped HTML and proper metadata', async () => {
  const sentPayloads: Array<{ from: string; to: string | string[]; subject: string; html: string }> = [];
  let seq = 0;

  const mockClient = createMockResendClient(async (payload) => {
    seq += 1;
    sentPayloads.push({
      from: payload.from,
      to: payload.to,
      subject: payload.subject,
      html: payload.html,
    });
    return { data: { id: `re_msg_${seq}` }, error: null };
  });

  const opts = {
    client: mockClient,
    fromEmail: 'orders@brelvano.com',
    adminEmail: 'ops@brelvano.com',
  };

  // 1. Customer Registration
  const r1 = await sendWelcomeEmail(
    { name: 'Nadia Islam', email: 'nadia@example.com' },
    mockSettings,
    'https://brelvano.vercel.app',
    opts,
  );
  assert.equal(r1.status, 'Dispatched');
  assert.equal(r1.sent, true);
  assert.equal(r1.messageId, 're_msg_1');
  assert.equal(r1.from, 'Brelvano <orders@brelvano.com>');

  // 2. Order Confirmation (checks XSS escaping of customerName)
  const r2 = await sendOrderConfirmationEmail(
    mockOrder,
    mockSettings,
    'https://brelvano.vercel.app',
    opts,
  );
  assert.equal(r2.status, 'Dispatched');
  assert.equal(r2.messageId, 're_msg_2');
  assert.ok(!r2.htmlBody.includes('<script>alert(1)</script>'));
  assert.ok(r2.htmlBody.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));

  // 3. Password Reset
  const r3 = await sendPasswordResetEmail(
    { name: 'Nadia Islam', email: 'nadia@example.com' },
    'https://brelvano.vercel.app/account?resetToken=abc123&email=nadia%40example.com',
    30,
    mockSettings,
    opts,
  );
  assert.equal(r3.status, 'Dispatched');
  assert.equal(r3.messageId, 're_msg_3');
  assert.ok(r3.htmlBody.includes('Set a New Password'));

  // 4. Order Status Update (Delivered)
  const r4 = await sendOrderStatusEmail(
    mockOrder,
    'Delivered',
    mockSettings,
    'https://brelvano.vercel.app',
    undefined,
    opts,
  );
  assert.equal(r4.status, 'Dispatched');
  assert.equal(r4.messageId, 're_msg_4');
  assert.ok(r4.subject.includes('Delivered'));

  // 5. Admin Notification (New Order)
  const r5 = await sendAdminNotificationEmail(
    { type: 'new_order', order: mockOrder },
    mockSettings,
    'https://brelvano.vercel.app',
    opts,
  );
  assert.equal(r5.status, 'Dispatched');
  assert.equal(r5.recipient, 'ops@brelvano.com');
  assert.equal(r5.messageId, 're_msg_5');

  // 6. Admin Test Email
  const r6 = await sendTestResendEmail(
    'ops@brelvano.com',
    mockSettings,
    'https://brelvano.vercel.app',
    opts,
  );
  assert.equal(r6.status, 'Dispatched');
  assert.equal(sentPayloads.length, 6);
});

test('error handling logs gracefully when RESEND_API_KEY is missing or Resend API returns an error', async () => {
  const missingKeyRes = await sendWelcomeEmail(
    { name: 'Test User', email: 'test@example.com' },
    mockSettings,
    'https://brelvano.vercel.app',
    { apiKey: '', fromEmail: 'orders@brelvano.com' },
  );
  assert.equal(missingKeyRes.status, 'Logged');
  assert.equal(missingKeyRes.sent, false);
  assert.ok(missingKeyRes.error?.includes('RESEND_API_KEY'));

  const apiErrorClient = createMockResendClient(async () => ({
    data: null,
    error: { message: 'Domain not verified in Resend' },
  }));
  const failedRes = await sendTestResendEmail(
    'test@example.com',
    mockSettings,
    'https://brelvano.vercel.app',
    { client: apiErrorClient, fromEmail: 'orders@unverified.example' },
  );
  assert.equal(failedRes.status, 'Failed');
  assert.equal(failedRes.sent, false);
  assert.equal(failedRes.error, 'Domain not verified in Resend');
});

test('security boundary: RESEND_API_KEY is never exposed in frontend and nodemailer/Gmail SMTP are absent', () => {
  const mailerSrc = fs.readFileSync(path.resolve(process.cwd(), 'server', 'mailer.ts'), 'utf-8');
  assert.ok(mailerSrc.includes("from 'resend'"));
  assert.ok(!mailerSrc.includes('nodemailer'));
  assert.ok(!mailerSrc.includes('SMTP_HOST'));

  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return walk(full);
      return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
    });

  for (const file of walk(path.resolve(process.cwd(), 'src'))) {
    const content = fs.readFileSync(file, 'utf-8');
    assert.ok(
      !content.includes('RESEND_API_KEY') && !content.includes('VITE_RESEND'),
      `Frontend file ${file} must never reference RESEND_API_KEY`,
    );
  }
});
