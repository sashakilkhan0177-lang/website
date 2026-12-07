/**
 * Transactional E-Commerce Order & Payment Consistency Service (`server/services/orderService.ts`)
 *
 * Guarantees:
 * - Idempotent order creation (in-flight lock + DB lookup + unique index guard)
 * - Atomic per-variant stock deduction preventing negative inventory & concurrent overselling
 * - Multi-document MongoDB transaction with automatic retry OR compensating rollback on failure
 * - Authoritative server-side pricing, coupon validation, and Inside/Outside Dhaka shipping
 * - Payment audit record persistence and strict order status state-machine enforcement
 */
import crypto from 'crypto';
import { applyCouponDiscount, calculateDeliveryCharge } from '../../src/shared/commerce';
import type {
  AdminUser,
  NotificationRecord,
  Order,
  OrderStatus,
  PaymentMethod,
  TrafficPlatform,
} from '../../src/shared/types';
import {
  resolveResendSender,
  sendAdminNotificationEmail,
  sendOrderConfirmationEmail,
  sendOrderStatusEmail,
  type DispatchedEmailResult,
} from '../integrations';
import {
  analyticsRepository,
  auditLogRepository,
  cartRepository,
  couponRepository,
  inventoryTransactionRepository,
  notificationRepository,
  orderRepository,
  paymentRepository,
  productRepository,
  reviewRepository,
  storeSettingsRepository,
  withConcurrencyLock,
} from '../repositories';
import { hashSessionToken, maskEmailAddress, maskPersonName, safeEqualString } from '../security';
import { HttpError } from '../utils';
import { ORDER_STATUS_VALUES } from '../validators';
import { mongoLifecycle } from './mongoLifecycle';
import {
  getAllowedNextStatuses,
  isValidOrderTransition,
  resolveInitialPaymentStatus,
  validatePaymentReferenceForMethod,
} from './orderLifecycle';

export interface CreateOrderInput {
  shippingAddress: Order['shippingAddress'];
  billingAddress?: Order['billingAddress'];
  items: Array<{ productId: string; variantId: string; quantity: number }>;
  couponCode?: string | null;
  paymentMethod: PaymentMethod;
  paymentReference?: string;
  sessionId?: string;
  visitorId?: string;
  firstTouchSource?: string;
  lastTouchSource?: string;
  utmCampaign?: string;
  idempotencyKey?: string;
}

async function recordEmailNotification(
  category: NotificationRecord['category'],
  result: DispatchedEmailResult,
): Promise<void> {
  await notificationRepository.record({
    id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
    channel: 'Email',
    category,
    recipient: result.recipient,
    subject: result.subject,
    message: result.textBody,
    status: result.status,
    provider: 'resend',
    messageId: result.messageId,
    error: result.error,
    createdAt: result.sentAt,
  });
}

function stripOrderSecrets(order: Order): Order {
  const clone = { ...order };
  delete clone.deliveryConfirmTokenHash;
  delete clone.deliveryConfirmTokenExpiresAt;
  delete clone.deliveryConfirmTokenUsedAt;
  return clone;
}

function isTokenValidForOrder(order: Order, rawToken?: string): boolean {
  const clean = String(rawToken || '').trim();
  if (!clean || !order.deliveryConfirmTokenHash || order.deliveryConfirmTokenUsedAt) return false;
  if (
    !order.deliveryConfirmTokenExpiresAt ||
    order.deliveryConfirmTokenExpiresAt <= new Date().toISOString()
  ) {
    return false;
  }
  return safeEqualString(hashSessionToken(clean), order.deliveryConfirmTokenHash);
}

export const orderService = {
  /**
   * Creates an order with full transactional consistency, atomic stock deduction,
   * duplicate prevention via idempotencyKey, and compensating rollback on failure.
   *
   * Optional `hooks.beforeOrderPersist` is available for deterministic rollback testing.
   */
  async createOrder(
    input: CreateOrderInput,
    options: {
      customerUserId?: string | null;
      baseUrl: string;
      skipEmails?: boolean;
      hooks?: { beforeOrderPersist?: () => Promise<void> | void };
    },
  ): Promise<{
    order: Order;
    duplicate?: boolean;
    deliveryConfirmToken?: string;
    emailStatus?: string;
    usedNativeTransaction?: boolean;
  }> {
    const emailKey = input.shippingAddress.email.trim().toLowerCase();
    const lockKey = input.idempotencyKey
      ? `order-idem:${emailKey}:${input.idempotencyKey}`
      : `order-create:${crypto.randomUUID()}`;

    return withConcurrencyLock(lockKey, async () => {
      const settings = await storeSettingsRepository.get();

      if (!settings.enabledPayments[input.paymentMethod]) {
        throw new HttpError(400, `${input.paymentMethod} is currently disabled.`);
      }

      const paymentRefCheck = validatePaymentReferenceForMethod(
        input.paymentMethod,
        input.paymentReference,
      );
      if (!paymentRefCheck.valid) {
        throw new HttpError(400, paymentRefCheck.reason || 'Invalid payment reference.');
      }

      // 1. Idempotency check (prevents duplicate checkouts on double-click / retries)
      if (input.idempotencyKey) {
        const existing = await orderRepository.findByIdempotencyKey(
          input.idempotencyKey,
          emailKey,
        );
        if (existing) {
          return { order: stripOrderSecrets(existing), duplicate: true };
        }
      }

      // 2. Merge duplicate product+variant lines so duplicate lines cannot bypass stock caps
      const mergedItems = new Map<string, { productId: string; variantId: string; quantity: number }>();
      for (const reqItem of input.items) {
        const key = `${reqItem.productId}::${reqItem.variantId}`;
        const prev = mergedItems.get(key);
        if (prev) prev.quantity += reqItem.quantity;
        else mergedItems.set(key, { ...reqItem });
      }
      const lineItems = Array.from(mergedItems.values());

      // 3. Pre-validate product existence and coupon validity before starting deductions
      let previewSubtotal = 0;
      const productCategoryMap = new Map<string, string>();
      for (const line of lineItems) {
        const product = await productRepository.findById(line.productId);
        if (!product || (product.status || 'Active') !== 'Active') {
          throw new HttpError(400, 'One of the selected products is no longer available.');
        }
        const variant = product.variants.find((v) => v.id === line.variantId);
        if (!variant || !variant.available || variant.stock < line.quantity) {
          throw new HttpError(
            400,
            `Insufficient stock for ${product.name} (${variant ? `${variant.color} / ${variant.size}` : 'variant'}).`,
          );
        }
        const unitPrice = Math.max(0, product.discountedPrice + variant.priceAdjustment);
        previewSubtotal += unitPrice * line.quantity;
        productCategoryMap.set(product.id, product.categoryId);
      }

      let discountAmount = 0;
      let appliedCode: string | null = null;
      if (input.couponCode) {
        const coupon = await couponRepository.findByCode(input.couponCode);
        let customerCouponUsage: number | undefined;
        if (coupon?.perCustomerLimit && coupon.perCustomerLimit > 0) {
          customerCouponUsage = await orderRepository.countCouponUsageByCustomer(
            coupon.code,
            emailKey,
            options.customerUserId,
          );
        }
        const couponRes = applyCouponDiscount(previewSubtotal, coupon || undefined, new Date().toISOString(), customerCouponUsage);
        if (!couponRes.valid) {
          throw new HttpError(400, couponRes.reason || 'Invalid coupon code.');
        }
        discountAmount = couponRes.discount;
        appliedCode = coupon!.code;
      }

      const rawDeliveryConfirmToken = crypto.randomBytes(32).toString('hex');
      const deliveryConfirmTokenHash = hashSessionToken(rawDeliveryConfirmToken);
      const deliveryConfirmTokenExpiresAt = new Date(
        Date.now() + 30 * 24 * 60 * 60 * 1000,
      ).toISOString();

      const now = new Date().toISOString();
      const orderNumber = `BRV-${Date.now().toString().slice(-4)}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const lowStockAlerts: Array<{
        productName: string;
        sku: string;
        color: string;
        size: string;
        remainingStock: number;
      }> = [];

      let usedNativeTransaction = false;

      // 4. Execute atomic multi-document transaction (with compensating rollback on non-replica setups)
      const createdOrder = await mongoLifecycle.runTransaction<Order>(async (tx) => {
        usedNativeTransaction = tx.usedNativeTransaction;

        const resolvedItems: Order['items'] = [];
        let authoritativeSubtotal = 0;

        // 4a. Atomically deduct every variant's stock and record inventory transaction
        for (const line of lineItems) {
          const deducted = await productRepository.atomicDeductVariantStock(
            line.productId,
            line.variantId,
            line.quantity,
            tx.session,
          );
          if (!deducted) {
            throw new HttpError(
              409,
              'Insufficient stock for one of your selected items (concurrent checkout detected). Please review your bag.',
              'INSUFFICIENT_STOCK',
            );
          }

          // Compensating rollback in case a later item or order persistence fails
          tx.registerRollback(async () => {
            await productRepository.atomicAdjustVariantStock(
              line.productId,
              line.variantId,
              line.quantity,
            );
          });

          const unitPrice = Math.max(
            0,
            deducted.product.discountedPrice + deducted.variant.priceAdjustment,
          );
          const lineTotal = unitPrice * line.quantity;
          authoritativeSubtotal += lineTotal;

          resolvedItems.push({
            productId: deducted.product.id,
            productName: deducted.product.name,
            productSlug: deducted.product.slug,
            variantId: deducted.variant.id,
            sku: deducted.variant.sku,
            color: deducted.variant.color,
            size: deducted.variant.size,
            image: deducted.variant.image || deducted.product.images[0] || '',
            quantity: line.quantity,
            unitPrice,
            lineTotal,
          });

          const invTxId = `inv-${crypto.randomUUID().slice(0, 8)}`;
          await inventoryTransactionRepository.record(
            {
              id: invTxId,
              productId: deducted.product.id,
              productName: deducted.product.name,
              variantId: deducted.variant.id,
              sku: deducted.variant.sku,
              color: deducted.variant.color,
              size: deducted.variant.size,
              delta: -line.quantity,
              previousStock: deducted.previousStock,
              newStock: deducted.newStock,
              reason: `Order ${orderNumber}`,
              actor: 'Checkout',
              createdAt: now,
            },
            tx.session,
          );
          tx.registerRollback(async () => {
            await inventoryTransactionRepository.deleteById(invTxId);
          });

          if (deducted.newStock <= settings.lowStockThreshold) {
            lowStockAlerts.push({
              productName: deducted.product.name,
              sku: deducted.variant.sku,
              color: deducted.variant.color,
              size: deducted.variant.size,
              remainingStock: deducted.newStock,
            });
          }
        }

        // 4b. Atomically increment coupon usage if applied
        if (appliedCode) {
          const incremented = await couponRepository.atomicIncrementUsage(appliedCode, tx.session);
          if (!incremented) {
            throw new HttpError(400, 'Coupon usage limit has been reached or coupon is inactive.');
          }
          const codeToRollback = appliedCode;
          tx.registerRollback(async () => {
            await couponRepository.atomicDecrementUsage(codeToRollback);
          });
        }

        // 4c. Server-side shipping & total calculation
        const shippingCalc = calculateDeliveryCharge(
          input.shippingAddress.district,
          authoritativeSubtotal - discountAmount,
          settings,
        );
        const totalAmount = Math.max(0, authoritativeSubtotal - discountAmount + shippingCalc.charge);

        const firstTouch = (input.firstTouchSource || 'Direct Traffic') as TrafficPlatform;
        const lastTouch = (input.lastTouchSource || firstTouch) as TrafficPlatform;
        const paymentStatus = resolveInitialPaymentStatus(input.paymentMethod);

        const order: Order = {
          id: `ord-${crypto.randomUUID().slice(0, 8)}`,
          orderNumber,
          userId: options.customerUserId || null,
          customerName: input.shippingAddress.fullName,
          customerEmail: emailKey,
          customerPhone: input.shippingAddress.phone,
          shippingAddress: input.shippingAddress,
          billingAddress: input.billingAddress || input.shippingAddress,
          items: resolvedItems,
          subtotal: authoritativeSubtotal,
          discountAmount,
          couponCode: appliedCode,
          deliveryCharge: shippingCalc.charge,
          totalAmount,
          paymentMethod: input.paymentMethod,
          paymentStatus,
          paymentReference: input.paymentReference || undefined,
          paymentHistory: [],
          deliveryConfirmTokenHash,
          deliveryConfirmTokenExpiresAt,
          status: 'New',
          deliveryZone: shippingCalc.zone,
          courierName: settings.courierPartners[0] || 'Steadfast Express',
          trackingCode: `TRK-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
          sessionId: input.sessionId || `sess-${crypto.randomUUID().slice(0, 8)}`,
          firstTouchSource: firstTouch,
          lastTouchSource: lastTouch,
          utmCampaign: input.utmCampaign || undefined,
          idempotencyKey: input.idempotencyKey || undefined,
          createdAt: now,
          updatedAt: now,
          statusHistory: [{ status: 'New', timestamp: now, note: `Placed via ${input.paymentMethod}` }],
        };

        if (options.hooks?.beforeOrderPersist) {
          await options.hooks.beforeOrderPersist();
        }

        // 4d. Persist Order & Payment audit record
        const savedOrder = await orderRepository.create(order, tx.session);
        tx.registerRollback(async () => {
          await orderRepository.deleteById(savedOrder.id);
        });

        await paymentRepository.create(
          {
            id: `pay-${crypto.randomUUID().slice(0, 8)}`,
            orderId: savedOrder.id,
            orderNumber: savedOrder.orderNumber,
            idempotencyKey: input.idempotencyKey || `pay-idem-${savedOrder.id}`,
            provider: savedOrder.paymentMethod,
            amount: savedOrder.totalAmount,
            currency: settings.currencyCode || 'BDT',
            status: savedOrder.paymentStatus,
            providerTransactionId: savedOrder.paymentReference,
            verifiedOnServer: false,
            auditNote: `Initial checkout record (${savedOrder.paymentMethod})`,
            createdAt: now,
            updatedAt: now,
          },
          tx.session,
        );
        tx.registerRollback(async () => {
          await paymentRepository.deleteByOrderId(savedOrder.id);
        });

        // 4e. Mark matching cart session converted
        if (input.sessionId) {
          await cartRepository.markConverted(input.sessionId, tx.session);
        }

        return savedOrder;
      });

      // 5. Record purchase analytics events per item (post-commit)
      await analyticsRepository.recordManyEvents(
        createdOrder.items.map((item) => ({
          id: `ev-${crypto.randomUUID().slice(0, 10)}`,
          sessionId: createdOrder.sessionId,
          visitorId: input.visitorId || createdOrder.sessionId,
          userId: createdOrder.userId,
          type: 'purchase' as const,
          productId: item.productId,
          categoryId: productCategoryMap.get(item.productId),
          variantId: item.variantId,
          color: item.color,
          size: item.size,
          quantity: item.quantity,
          value: item.lineTotal,
          firstTouchSource: createdOrder.firstTouchSource,
          lastTouchSource: createdOrder.lastTouchSource,
          utmCampaign: createdOrder.utmCampaign,
          timestamp: now,
        })),
      );

      // 6. Dispatch transactional emails & record notifications
      let emailStatus = 'Logged';
      if (!options.skipEmails) {
        const [customerEmailRes, adminOrderRes, ...lowStockEmailRes] = await Promise.all([
          sendOrderConfirmationEmail(createdOrder, settings, options.baseUrl, {
            deliveryConfirmToken: rawDeliveryConfirmToken,
          }),
          sendAdminNotificationEmail({ type: 'new_order', order: createdOrder }, settings, options.baseUrl),
          ...lowStockAlerts.map((alert) =>
            sendAdminNotificationEmail({ type: 'low_stock', ...alert }, settings, options.baseUrl),
          ),
        ]);
        emailStatus = customerEmailRes.status;
        await Promise.all([
          recordEmailNotification('Order Confirmation', customerEmailRes),
          recordEmailNotification('Admin Alert', adminOrderRes),
          ...lowStockEmailRes.map((lsRes) => recordEmailNotification('Low Stock', lsRes)),
        ]);
      }

      return {
        order: stripOrderSecrets(createdOrder),
        deliveryConfirmToken: rawDeliveryConfirmToken,
        emailStatus,
        usedNativeTransaction,
      };
    });
  },

  async buildTrackedOrderPayload(
    order: Order,
    baseUrl: string,
    latestEmail?: DispatchedEmailResult,
    isAuthorizedOwner = false,
    confirmToken?: string,
  ) {
    const [settings, productReviews, loggedDeliveryNotification] = await Promise.all([
      storeSettingsRepository.get(),
      reviewRepository.findAll(),
      notificationRepository.findDeliveryEmailForOrder(order.customerEmail, order.orderNumber),
    ]);

    const hasValidToken = isTokenValidForOrder(order, confirmToken);
    const isAuthorizedViewer = isAuthorizedOwner || hasValidToken;

    const reviewedProductIds = order.items
      .filter((item) =>
        productReviews.some(
          (r) =>
            r.productId === item.productId &&
            ((r.orderNumber && r.orderNumber.toUpperCase() === order.orderNumber.toUpperCase()) ||
              (!r.orderNumber &&
                ((order.userId && r.userId === order.userId) ||
                  r.customerName.trim().toLowerCase() === order.customerName.trim().toLowerCase()))),
        ),
      )
      .map((i) => i.productId);

    const displayEmail = isAuthorizedViewer ? order.customerEmail : maskEmailAddress(order.customerEmail);
    const displayName = isAuthorizedViewer ? order.customerName : maskPersonName(order.customerName);
    const trackUrl = `${baseUrl}/track-order?order=${encodeURIComponent(order.orderNumber)}`;
    const itemsLines = order.items
      .map((i) => `• ${i.productName} (${i.color} / ${i.size}) × ${i.quantity} — ৳${i.lineTotal.toLocaleString()}`)
      .join('\n');
    const deliveredSubject = `Order ${order.orderNumber} Delivered — Thank You & Rate Your ${settings.brandName} Purchase`;
    const deliveredBody = [
      `Dear ${displayName},`,
      '',
      `Great news! Your ${settings.brandName} order ${order.orderNumber} has been marked as DELIVERED.`,
      '',
      `Order Summary:`,
      itemsLines,
      `Delivery Charge (${order.deliveryZone}): ৳${order.deliveryCharge.toLocaleString()}`,
      `Total (${order.paymentMethod} · ${order.paymentStatus}): ৳${order.totalAmount.toLocaleString()}`,
      `Courier: ${order.courierName} (Tracking: ${order.trackingCode})`,
      '',
      `★ Rate & Review Your Delivered Items:`,
      `${trackUrl}#rate-order`,
      '',
      `${settings.brandName} — ${settings.tagline}`,
    ].join('\n');

    const deliveryEmail =
      latestEmail
        ? { ...latestEmail, recipient: displayEmail }
        : order.status === 'Delivered'
          ? {
              provider: 'resend' as const,
              sent: loggedDeliveryNotification?.status === 'Dispatched',
              status: (loggedDeliveryNotification?.status || 'Logged') as 'Dispatched' | 'Failed' | 'Logged',
              messageId: loggedDeliveryNotification?.messageId,
              error: loggedDeliveryNotification?.error,
              from: resolveResendSender(settings),
              recipient: displayEmail,
              subject: loggedDeliveryNotification?.subject || deliveredSubject,
              textBody: loggedDeliveryNotification?.message || deliveredBody,
              htmlBody: '',
              sentAt: loggedDeliveryNotification?.createdAt || order.updatedAt,
            }
          : null;

    return {
      orderNumber: order.orderNumber,
      status: order.status,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      customerName: displayName,
      customerEmail: displayEmail,
      deliveryZone: order.deliveryZone,
      courierName: order.courierName,
      trackingCode: order.trackingCode,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      subtotal: order.subtotal,
      discountAmount: order.discountAmount,
      deliveryCharge: order.deliveryCharge,
      totalAmount: order.totalAmount,
      items: order.items,
      statusHistory: order.statusHistory,
      destination: `${order.shippingAddress.area}, ${order.shippingAddress.district}`,
      authorizedViewer: isAuthorizedViewer,
      canConfirmDelivery:
        isAuthorizedViewer && ['Confirmed', 'Processing', 'Shipped'].includes(order.status),
      canRateAndReview: order.status === 'Delivered',
      reviewedProductIds,
      deliveryEmail,
    };
  },

  async confirmDeliveryByCustomer(params: {
    orderNumber: string;
    baseUrl: string;
    confirmToken?: string;
    customerSession?: { subjectId: string; email: string } | null;
    adminUser?: AdminUser | null;
  }) {
    const order = await orderRepository.findByOrderNumber(params.orderNumber);
    if (!order) {
      throw new HttpError(404, 'Order not found.');
    }

    const isAdminActor = Boolean(params.adminUser);
    const isOrderOwner = Boolean(
      params.customerSession &&
        ((order.userId && params.customerSession.subjectId === order.userId) ||
          params.customerSession.email.toLowerCase() === order.customerEmail.toLowerCase()),
    );
    const cleanToken = String(params.confirmToken || '').trim();
    const hasTokenAuth = isTokenValidForOrder(order, cleanToken);

    if (!isAdminActor && !isOrderOwner && !hasTokenAuth) {
      if (!params.customerSession && !cleanToken) {
        throw new HttpError(
          401,
          'Authentication or a valid delivery confirmation token is required to confirm delivery.',
          'DELIVERY_CONFIRM_AUTH_REQUIRED',
        );
      }
      throw new HttpError(
        403,
        'You are not authorized to confirm delivery for this order, or the confirmation token is invalid or expired.',
        'DELIVERY_CONFIRM_FORBIDDEN',
      );
    }

    if (order.status === 'Delivered') {
      throw new HttpError(400, 'Delivery for this order has already been confirmed.');
    }
    if (['Cancelled', 'Returned', 'Refunded'].includes(order.status)) {
      throw new HttpError(400, `Cannot confirm delivery on a ${order.status} order.`);
    }
    if (!['Confirmed', 'Processing', 'Shipped'].includes(order.status)) {
      throw new HttpError(
        400,
        'This order is awaiting acceptance by Brelvano. Once accepted, you can confirm delivery and rate your purchase.',
      );
    }

    const now = new Date().toISOString();

    if (!isAdminActor && !isOrderOwner && hasTokenAuth) {
      const consumed = await orderRepository.consumeDeliveryConfirmToken(
        order.id,
        hashSessionToken(cleanToken),
        now,
      );
      if (!consumed) {
        throw new HttpError(
          403,
          'This delivery confirmation link has already been used or has expired.',
          'DELIVERY_TOKEN_INVALID',
        );
      }
    }

    const actorNote = isAdminActor
      ? `Delivery confirmed by ${params.adminUser!.email}`
      : isOrderOwner
        ? 'Delivery accepted & confirmed by verified customer'
        : 'Delivery accepted & confirmed via verified confirmation token';

    const updatedHistory = [
      ...order.statusHistory,
      { status: 'Delivered' as const, timestamp: now, note: actorNote },
    ];
    // Preserve paymentStatus honestly — delivery confirmation must NEVER auto-mark an order Paid
    const updatedOrder = (await orderRepository.updateById(order.id, {
      status: 'Delivered',
      updatedAt: now,
      statusHistory: updatedHistory,
    }))!;

    const settings = await storeSettingsRepository.get();
    const [emailResult, adminDeliveryRes] = await Promise.all([
      sendOrderStatusEmail(updatedOrder, 'Delivered', settings, params.baseUrl),
      sendAdminNotificationEmail(
        { type: 'delivery_confirmed', order: updatedOrder },
        settings,
        params.baseUrl,
      ),
    ]);
    await Promise.all([
      recordEmailNotification('Delivery', emailResult),
      recordEmailNotification('Admin Alert', adminDeliveryRes),
    ]);

    return {
      order: await this.buildTrackedOrderPayload(
        updatedOrder,
        params.baseUrl,
        emailResult,
        isAdminActor || isOrderOwner || hasTokenAuth,
      ),
      emailDispatched: emailResult,
    };
  },

  async updateOrderStatusByAdmin(
    orderId: string,
    payload: { status: OrderStatus; courierName?: string; trackingCode?: string; note?: string },
    admin: AdminUser,
    baseUrl: string,
  ) {
    const order = await orderRepository.findById(orderId);
    if (!order) throw new HttpError(404, 'Order not found.');
    if (!ORDER_STATUS_VALUES.includes(payload.status)) {
      throw new HttpError(400, 'Invalid order status.');
    }
    if (!isValidOrderTransition(order.status, payload.status)) {
      throw new HttpError(
        400,
        `Cannot transition order from ${order.status} to ${payload.status}. Allowed next statuses: ${getAllowedNextStatuses(order.status).join(', ')}.`,
      );
    }

    const now = new Date().toISOString();
    const restockStatuses: OrderStatus[] = ['Cancelled', 'Returned', 'Refunded'];
    const wasRestocked = restockStatuses.includes(order.status);
    const willRestock = restockStatuses.includes(payload.status);

    const updatedOrder = await mongoLifecycle.runTransaction<{
      saved: Order;
      generatedDeliveryToken: string | undefined;
    }>(async (tx) => {
      if (!wasRestocked && willRestock) {
        for (const item of order.items) {
          const adj = await productRepository.atomicAdjustVariantStock(
            item.productId,
            item.variantId,
            item.quantity,
            { session: tx.session },
          );
          if (adj) {
            await inventoryTransactionRepository.record(
              {
                id: `inv-${crypto.randomUUID().slice(0, 8)}`,
                productId: adj.product.id,
                productName: adj.product.name,
                variantId: adj.variant.id,
                sku: adj.variant.sku,
                color: adj.variant.color,
                size: adj.variant.size,
                delta: item.quantity,
                previousStock: adj.previousStock,
                newStock: adj.newStock,
                reason: `Restocked (${payload.status}) ${order.orderNumber}`,
                actor: admin.email,
                createdAt: now,
              },
              tx.session,
            );
          }
        }
        if (order.couponCode) {
          await couponRepository.atomicDecrementUsage(order.couponCode, tx.session);
        }
      } else if (wasRestocked && !willRestock) {
        for (const item of order.items) {
          const adj = await productRepository.atomicAdjustVariantStock(
            item.productId,
            item.variantId,
            -item.quantity,
            { allowClampToZero: true, session: tx.session },
          );
          if (adj) {
            await inventoryTransactionRepository.record(
              {
                id: `inv-${crypto.randomUUID().slice(0, 8)}`,
                productId: adj.product.id,
                productName: adj.product.name,
                variantId: adj.variant.id,
                sku: adj.variant.sku,
                color: adj.variant.color,
                size: adj.variant.size,
                delta: -item.quantity,
                previousStock: adj.previousStock,
                newStock: adj.newStock,
                reason: `Reopened (${payload.status}) ${order.orderNumber}`,
                actor: admin.email,
                createdAt: now,
              },
              tx.session,
            );
          }
        }
        if (order.couponCode) {
          await couponRepository.atomicIncrementUsage(order.couponCode, tx.session);
        }
      }

      const nextPaymentStatus =
        payload.status === 'Refunded' ? 'Refunded' : order.paymentStatus;

      const updatedHistory = [
        ...order.statusHistory,
        {
          status: payload.status,
          timestamp: now,
          note: payload.note ? payload.note.slice(0, 200) : `Updated by ${admin.name}`,
        },
      ];

      let generatedDeliveryToken: string | undefined;
      let tokenPatch: Partial<Order> = {};
      if (
        ['Confirmed', 'Processing', 'Shipped'].includes(payload.status) &&
        !order.deliveryConfirmTokenHash
      ) {
        generatedDeliveryToken = crypto.randomBytes(32).toString('hex');
        tokenPatch = {
          deliveryConfirmTokenHash: hashSessionToken(generatedDeliveryToken),
          deliveryConfirmTokenExpiresAt: new Date(
            Date.now() + 30 * 24 * 60 * 60 * 1000,
          ).toISOString(),
        };
      }

      const saved = (await orderRepository.updateById(
        order.id,
        {
          status: payload.status,
          paymentStatus: nextPaymentStatus,
          courierName: payload.courierName ? payload.courierName.trim().slice(0, 80) : order.courierName,
          trackingCode: payload.trackingCode ? payload.trackingCode.trim().slice(0, 80) : order.trackingCode,
          updatedAt: now,
          statusHistory: updatedHistory,
          ...tokenPatch,
        },
        tx.session,
      ))!;

      if (nextPaymentStatus !== order.paymentStatus) {
        await paymentRepository.updateStatusByOrderNumber(
          order.orderNumber,
          nextPaymentStatus,
          { verifiedBy: admin.email, auditNote: `Order moved to ${payload.status}` },
          tx.session,
        );
      }

      return { saved, generatedDeliveryToken };
    });

    const settings = await storeSettingsRepository.get();
    let emailDispatched: DispatchedEmailResult | null = null;
    if (
      ['Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled', 'Returned', 'Refunded'].includes(
        payload.status,
      )
    ) {
      emailDispatched = await sendOrderStatusEmail(
        updatedOrder.saved,
        payload.status,
        settings,
        baseUrl,
        payload.note ? payload.note.slice(0, 200) : undefined,
        { deliveryConfirmToken: updatedOrder.generatedDeliveryToken },
      );
      const category: NotificationRecord['category'] =
        payload.status === 'Confirmed'
          ? 'Order Confirmation'
          : payload.status === 'Shipped'
            ? 'Shipping'
            : payload.status === 'Delivered'
              ? 'Delivery'
              : payload.status === 'Refunded'
                ? 'Payment'
                : 'Shipping';
      await recordEmailNotification(category, emailDispatched);
    }

    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'ORDER_STATUS_UPDATED',
      target: `${updatedOrder.saved.orderNumber} -> ${payload.status}`,
      timestamp: now,
    });

    return { order: stripOrderSecrets(updatedOrder.saved), emailDispatched };
  },

  async verifyOrderPaymentByAdmin(
    orderId: string,
    payload: { action: 'verify' | 'reject'; note?: string; verifiedReference?: string },
    admin: AdminUser,
  ) {
    return withConcurrencyLock(`payment-verify:${orderId}`, async () => {
      const order = await orderRepository.findById(orderId);
      if (!order) throw new HttpError(404, 'Order not found.');

      if (['Cancelled', 'Refunded'].includes(order.status)) {
        throw new HttpError(400, `Cannot modify payment status on a ${order.status} order.`);
      }

      const now = new Date().toISOString();
      const note = payload.note ? payload.note.trim().slice(0, 300) : undefined;
      const nextReference = payload.verifiedReference
        ? payload.verifiedReference.trim().slice(0, 120)
        : order.paymentReference;

      if (payload.action === 'verify') {
        if (order.paymentStatus === 'Paid') {
          throw new HttpError(
            409,
            'Payment for this order has already been verified as Paid.',
            'PAYMENT_ALREADY_VERIFIED',
          );
        }
        if (order.paymentMethod !== 'Cash on Delivery') {
          const refCheck = validatePaymentReferenceForMethod(order.paymentMethod, nextReference);
          if (!refCheck.valid) {
            throw new HttpError(
              400,
              refCheck.reason || 'A valid non-card transaction reference is required to verify digital payment.',
            );
          }
        }

        const entry = {
          status: 'Paid' as const,
          action: 'verified' as const,
          verifiedBy: admin.email,
          role: admin.role,
          note: note || `Verified ${order.paymentMethod} payment`,
          reference: nextReference,
          timestamp: now,
        };

        const updatedOrder = (await orderRepository.updateById(order.id, {
          paymentStatus: 'Paid',
          paymentReference: nextReference,
          paymentVerifiedBy: admin.email,
          paymentVerifiedAt: now,
          paymentRejectionReason: undefined,
          paymentHistory: [...(order.paymentHistory || []), entry],
          updatedAt: now,
        }))!;

        const payment = await paymentRepository.updateStatusByOrderNumber(order.orderNumber, 'Paid', {
          verifiedBy: admin.email,
          auditNote: entry.note,
        });

        await auditLogRepository.record({
          id: `log-${crypto.randomUUID().slice(0, 8)}`,
          adminEmail: admin.email,
          adminRole: admin.role,
          action: 'PAYMENT_VERIFIED',
          target: `${order.orderNumber} (${order.paymentMethod})`,
          timestamp: now,
        });

        return { order: stripOrderSecrets(updatedOrder), payment };
      }

      if (order.paymentStatus === 'Paid') {
        throw new HttpError(
          409,
          'Cannot reject an order whose payment is already verified as Paid. Issue a refund instead.',
          'PAYMENT_ALREADY_PAID',
        );
      }

      const nextStatus = order.paymentMethod === 'Cash on Delivery' ? 'Unpaid' : 'Failed';
      const rejectionNote = note || 'Payment verification rejected by administrator';
      const entry = {
        status: nextStatus as Order['paymentStatus'],
        action: 'rejected' as const,
        verifiedBy: admin.email,
        role: admin.role,
        note: rejectionNote,
        reference: nextReference,
        timestamp: now,
      };

      const updatedOrder = (await orderRepository.updateById(order.id, {
        paymentStatus: nextStatus,
        paymentVerifiedBy: admin.email,
        paymentVerifiedAt: now,
        paymentRejectionReason: rejectionNote,
        paymentHistory: [...(order.paymentHistory || []), entry],
        updatedAt: now,
      }))!;

      const payment = await paymentRepository.updateStatusByOrderNumber(order.orderNumber, nextStatus, {
        verifiedBy: admin.email,
        auditNote: rejectionNote,
      });

      await auditLogRepository.record({
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        adminEmail: admin.email,
        adminRole: admin.role,
        action: 'PAYMENT_REJECTED',
        target: `${order.orderNumber} (${rejectionNote})`,
        timestamp: now,
      });

      return { order: stripOrderSecrets(updatedOrder), payment };
    });
  },
};
