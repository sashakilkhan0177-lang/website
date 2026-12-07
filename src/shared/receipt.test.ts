import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeReceiptHtml,
  getReceiptFilename,
  renderVirtualReceiptHtml,
  type VirtualReceiptInput,
} from './receipt';

test('escapeReceiptHtml neutralizes HTML and script injection payloads', () => {
  assert.equal(
    escapeReceiptHtml('<script>alert("xss")</script>'),
    '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;',
  );
  assert.equal(escapeReceiptHtml("O'Brien & Co"), 'O&#39;Brien &amp; Co');
});

test('getReceiptFilename sanitizes order number into safe download filename', () => {
  assert.equal(getReceiptFilename('BRV-261101'), 'Brelvano-Receipt-BRV-261101.html');
  assert.equal(getReceiptFilename('../evil/BRV-99'), 'Brelvano-Receipt-evilBRV-99.html');
});

test('renderVirtualReceiptHtml builds complete Brelvano receipt with totals, payment details, and escaped content', () => {
  const receipt: VirtualReceiptInput = {
    orderNumber: 'BRV-261205',
    trackingCode: 'TRK-88291',
    createdAt: '2026-12-04T12:00:00.000Z',
    status: 'New',
    customerName: '<img src=x onerror=alert(1)> Nusrat',
    customerEmail: 'nusrat@example.com',
    customerPhone: '+8801712345678',
    destination: 'House 12, Gulshan, Dhaka',
    deliveryZone: 'Inside Dhaka',
    courierName: 'Pathao Courier',
    paymentMethod: 'bKash',
    paymentStatus: 'Pending Verification',
    paymentReference: 'TRX99812',
    items: [
      {
        productId: 'prod-blazer-01',
        productName: 'Brelvano Aurelia Double-Breasted Blazer',
        productSlug: 'brelvano-aurelia-blazer',
        variantId: 'v-1',
        sku: 'BRV-BLZ-004-BLK-M',
        color: 'Midnight Black',
        size: 'M',
        image: '',
        quantity: 1,
        unitPrice: 7800,
        lineTotal: 7800,
      },
    ],
    subtotal: 7800,
    discountAmount: 780,
    couponCode: 'BRELVANO10',
    deliveryCharge: 80,
    totalAmount: 7100,
  };

  const html = renderVirtualReceiptHtml(receipt, {
    storeEmail: 'brelvanofashion@gmail.com',
    storePhone: '+880 1812-102233',
    storeAddress: 'Purbo Rampura, Dhaka, Bangladesh, 1219',
  });

  assert.ok(html.includes('BRELVANO'));
  assert.ok(html.includes('Virtual Payment Receipt'));
  assert.ok(html.includes('BRV-261205'));
  assert.ok(html.includes('TRK-88291'));
  assert.ok(html.includes('bKash'));
  assert.ok(html.includes('TRX99812'));
  assert.ok(html.includes('BRELVANO10'));
  assert.ok(html.includes('৳7,100'));
  // Ensure raw injected tag is escaped
  assert.ok(!html.includes('<img src=x onerror=alert(1)>'));
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt; Nusrat'));
});
