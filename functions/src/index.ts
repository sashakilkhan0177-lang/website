import * as admin from 'firebase-admin';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onDocumentCreated, onDocumentUpdated } from 'firebase-functions/v2/firestore';

admin.initializeApp();
const db = admin.firestore();

const BOOTSTRAPPED_ADMIN_EMAIL = 'sa.shakil.khan0177@gmail.com';
const VALID_ORDER_STATUSES = new Set([
  'New',
  'Pending',
  'Confirmed',
  'Processing',
  'Shipped',
  'Delivered',
  'Cancelled',
  'Returned',
  'Refunded',
]);

async function assertAdmin(auth: { uid: string; token?: { email?: string; email_verified?: boolean } } | undefined) {
  if (!auth?.uid || !auth.token?.email_verified) {
    throw new HttpsError('unauthenticated', 'Verified authentication is required.');
  }
  if (auth.token.email === BOOTSTRAPPED_ADMIN_EMAIL) return;
  const adminSnap = await db.collection('admins').doc(auth.uid).get();
  if (!adminSnap.exists) {
    throw new HttpsError('permission-denied', 'Admin privileges are required.');
  }
}

interface OrderRequestItem {
  productId: string;
  variantId: string;
  quantity: number;
}

/**
 * Authoritative Order Creation & Stock Deduction
 * Never trusts product prices, discounts, delivery fees, or stock from the client.
 */
export const createAuthoritativeOrder = onCall(async (request) => {
  if (!request.auth?.uid || !request.auth.token.email_verified) {
    throw new HttpsError('unauthenticated', 'Please sign in with a verified account.');
  }

  const uid = request.auth.uid;
  const { items, district, couponCode, paymentMethod, idempotencyKey } = request.data as {
    items?: OrderRequestItem[];
    district?: string;
    couponCode?: string;
    paymentMethod?: string;
    idempotencyKey?: string;
  };

  if (!Array.isArray(items) || items.length === 0 || items.length > 50) {
    throw new HttpsError('invalid-argument', 'A valid cart with 1 to 50 items is required.');
  }

  const allowedPayments = new Set(['Cash on Delivery', 'bKash', 'Nagad', 'Card']);
  if (!paymentMethod || !allowedPayments.has(paymentMethod)) {
    throw new HttpsError('invalid-argument', 'Unsupported payment method.');
  }

  // Idempotent duplicate order protection
  if (idempotencyKey && typeof idempotencyKey === 'string') {
    const existingOrder = await db
      .collection('orders')
      .where('ownerUid', '==', uid)
      .where('idempotencyKey', '==', idempotencyKey.slice(0, 80))
      .limit(1)
      .get();
    if (!existingOrder.empty) {
      return { orderNumber: existingOrder.docs[0].id, duplicate: true };
    }
  }

  const settingsSnap = await db.collection('settings').doc('storefront').get();
  const settings = settingsSnap.data() || {
    insideDhakaCharge: 80,
    outsideDhakaCharge: 150,
    freeShippingThreshold: 5000,
  };

  const orderNumber = `BRV-${Date.now().toString().slice(-6)}`;

  const result = await db.runTransaction(async (tx) => {
    let subtotal = 0;
    let totalItems = 0;
    const verifiedItems: Array<Record<string, unknown>> = [];

    for (const reqItem of items) {
      const qty = Math.max(1, Math.min(25, Math.floor(Number(reqItem.quantity) || 1)));
      const productRef = db.collection('products').doc(String(reqItem.productId));
      const productSnap = await tx.get(productRef);
      if (!productSnap.exists) {
        throw new HttpsError('not-found', `Product ${reqItem.productId} not found.`);
      }
      const product = productSnap.data()!;
      if (product.status !== 'Active') {
        throw new HttpsError('failed-precondition', `${product.name} is not available for purchase.`);
      }
      const variants = Array.isArray(product.variants) ? [...product.variants] : [];
      const vIdx = variants.findIndex((v) => v.id === reqItem.variantId);
      if (vIdx === -1) {
        throw new HttpsError('not-found', `Selected variant for ${product.name} is unavailable.`);
      }
      const variant = variants[vIdx];
      if ((variant.stock || 0) < qty) {
        throw new HttpsError('failed-precondition', `Insufficient stock for ${product.name} (${variant.color} / ${variant.size}).`);
      }

      const basePrice = Number(product.discountedPrice || product.regularPrice || 0);
      const unitPrice = Math.max(0, basePrice + Number(variant.priceAdjustment || 0));
      const lineTotal = unitPrice * qty;
      subtotal += lineTotal;
      totalItems += qty;

      variants[vIdx] = {
        ...variant,
        stock: variant.stock - qty,
        available: variant.stock - qty > 0,
      };
      tx.update(productRef, {
        variants,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      verifiedItems.push({
        productId: product.id,
        productName: product.name,
        variantId: variant.id,
        sku: variant.sku,
        color: variant.color,
        size: variant.size,
        quantity: qty,
        unitPrice,
        lineTotal,
      });
    }

    // Server-side coupon validation
    let discountAmount = 0;
    if (couponCode && typeof couponCode === 'string') {
      const normalizedCode = couponCode.trim().toUpperCase();
      const couponSnap = await db
        .collection('coupons')
        .where('code', '==', normalizedCode)
        .limit(1)
        .get();
      if (!couponSnap.empty) {
        const couponDoc = couponSnap.docs[0];
        const coupon = couponDoc.data();
        const notExpired = new Date(coupon.expiresAt).getTime() >= Date.now();
        const underLimit = !coupon.usageLimit || coupon.usedCount < coupon.usageLimit;
        if (coupon.active && notExpired && underLimit && subtotal >= (coupon.minOrderAmount || 0)) {
          discountAmount =
            coupon.type === 'percentage'
              ? Math.round((subtotal * Number(coupon.value || 0)) / 100)
              : Math.round(Number(coupon.value || 0));
          if (coupon.maxDiscount && coupon.maxDiscount > 0) {
            discountAmount = Math.min(discountAmount, Number(coupon.maxDiscount));
          }
          discountAmount = Math.min(discountAmount, subtotal);
          tx.update(couponDoc.ref, {
            usedCount: admin.firestore.FieldValue.increment(1),
          });
        }
      }
    }

    const isDhaka = (district || 'Dhaka').trim().toLowerCase() === 'dhaka';
    const deliveryCharge =
      settings.freeShippingThreshold > 0 && subtotal >= settings.freeShippingThreshold
        ? 0
        : isDhaka
          ? Number(settings.insideDhakaCharge || 80)
          : Number(settings.outsideDhakaCharge || 150);

    const totalAmount = Math.max(0, subtotal - discountAmount + deliveryCharge);
    const now = admin.firestore.FieldValue.serverTimestamp();

    const orderDoc = {
      orderNumber,
      ownerUid: uid,
      status: 'New',
      totalAmount,
      deliveryCharge,
      paymentMethod,
      itemCount: totalItems,
      createdAt: now,
      updatedAt: now,
    };

    tx.set(db.collection('orders').doc(orderNumber), orderDoc);
    tx.set(db.collection('users').doc(uid).collection('orders').doc(orderNumber), orderDoc);

    return { orderNumber, subtotal, discountAmount, deliveryCharge, totalAmount, items: verifiedItems };
  });

  return result;
});

/**
 * Admin-Only Order Status Update
 */
export const updateOrderStatusAdmin = onCall(async (request) => {
  await assertAdmin(request.auth);
  const { orderNumber, status } = request.data as { orderNumber?: string; status?: string };
  if (!orderNumber || !status || !VALID_ORDER_STATUSES.has(status)) {
    throw new HttpsError('invalid-argument', 'Valid orderNumber and status are required.');
  }
  const orderRef = db.collection('orders').doc(orderNumber);
  const snap = await orderRef.get();
  if (!snap.exists) {
    throw new HttpsError('not-found', 'Order not found.');
  }
  const ownerUid = snap.data()?.ownerUid;
  const now = admin.firestore.FieldValue.serverTimestamp();
  await orderRef.update({ status, updatedAt: now });
  if (ownerUid) {
    await db.collection('users').doc(ownerUid).collection('orders').doc(orderNumber).update({
      status,
      updatedAt: now,
    });
  }
  return { ok: true, orderNumber, status };
});

/**
 * Firestore Trigger: Create customer & admin notifications + optional FCM push on new order
 */
export const onOrderCreatedNotify = onDocumentCreated('orders/{orderId}', async (event) => {
  const data = event.data?.data();
  if (!data) return;
  const orderId = event.params.orderId;
  const ownerUid = String(data.ownerUid || '');

  const notifId = `notif-${orderId}-new`;
  await db.collection('notifications').doc(notifId).set({
    id: notifId,
    userId: ownerUid,
    type: 'new_order',
    title: `Order ${orderId} Received`,
    message: `Your Brelvano order ${orderId} for ৳${Number(data.totalAmount || 0).toLocaleString()} has been received.`,
    read: false,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  // Dispatch FCM push notification if customer registered an FCM token
  if (ownerUid) {
    const userSnap = await db.collection('users').doc(ownerUid).get();
    const fcmToken = userSnap.data()?.fcmToken;
    if (typeof fcmToken === 'string' && fcmToken.length > 10) {
      await admin.messaging().send({
        token: fcmToken,
        notification: {
          title: `Brelvano Order ${orderId} Confirmed`,
          body: `Thank you for shopping with Brelvano. Total: ৳${Number(data.totalAmount || 0).toLocaleString()}.`,
        },
      }).catch(() => {});
    }
  }
});

/**
 * Firestore Trigger: Notify customer when order status changes (Shipped / Delivered / Confirmed)
 */
export const onOrderStatusUpdatedNotify = onDocumentUpdated('orders/{orderId}', async (event) => {
  const before = event.data?.before.data();
  const after = event.data?.after.data();
  if (!before || !after || before.status === after.status) return;

  const orderId = event.params.orderId;
  const ownerUid = String(after.ownerUid || '');
  const status = String(after.status || '');
  const typeMap: Record<string, string> = {
    Confirmed: 'order_confirmed',
    Shipped: 'order_shipped',
    Delivered: 'order_delivered',
  };
  const notifType = typeMap[status] || 'order_confirmed';
  const notifId = `notif-${orderId}-${status.toLowerCase()}`;

  await db.collection('notifications').doc(notifId).set({
    id: notifId,
    userId: ownerUid,
    type: notifType,
    title: `Order ${orderId} — ${status}`,
    message: `Your Brelvano order ${orderId} status has been updated to ${status}.`,
    read: false,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
});
