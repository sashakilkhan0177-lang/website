/**
 * Checkout, Order Tracking & Delivery Confirmation Controllers
 * (`server/controllers/orderController.ts`)
 */
import { adminUserRepository, orderRepository } from '../repositories';
import { resolveSessionFromRequest, stripDollarKeys } from '../security';
import { hasPermission } from '../../src/shared/commerce';
import { orderService } from '../services/orderService';
import { asyncHandler, getSafeBaseUrl } from '../utils';
import { confirmDeliverySchema, createOrderSchema } from '../validators';

export const orderController = {
  createOrder: asyncHandler(async (req, res) => {
    const parsed = createOrderSchema.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete all required shipping and item details.' });
      return;
    }
    const customerSession = await resolveSessionFromRequest(req, 'customer');
    const result = await orderService.createOrder(parsed.data, {
      customerUserId: customerSession?.subjectId || null,
      baseUrl: getSafeBaseUrl(req),
    });

    if (result.duplicate) {
      res.status(200).json({ order: result.order, duplicate: true });
      return;
    }
    res.status(201).json({
      order: result.order,
      deliveryConfirmToken: result.deliveryConfirmToken,
      emailStatus: result.emailStatus,
    });
  }),

  trackOrder: asyncHandler(async (req, res) => {
    const num = String(req.params.orderNumber || '').trim().toUpperCase();
    const order = await orderRepository.findByOrderNumber(num);
    if (!order) {
      res.status(404).json({ error: 'No order found with that order number.' });
      return;
    }

    const [customerSession, adminSession] = await Promise.all([
      resolveSessionFromRequest(req, 'customer'),
      resolveSessionFromRequest(req, 'admin'),
    ]);
    const confirmToken =
      (typeof req.query.token === 'string' ? req.query.token : '') ||
      (typeof req.headers['x-delivery-token'] === 'string' ? req.headers['x-delivery-token'] : '');

    const isAuthorizedOwner = Boolean(
      adminSession ||
        (customerSession &&
          ((order.userId && customerSession.subjectId === order.userId) ||
            customerSession.email.toLowerCase() === order.customerEmail.toLowerCase())),
    );

    const tracked = await orderService.buildTrackedOrderPayload(
      order,
      getSafeBaseUrl(req),
      undefined,
      isAuthorizedOwner,
      confirmToken,
    );
    res.json({ order: tracked });
  }),

  confirmDelivery: asyncHandler(async (req, res) => {
    const num = String(req.params.orderNumber || '').trim().toUpperCase();
    const parsedBody = confirmDeliverySchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsedBody.success) {
      res.status(400).json({ error: 'Invalid delivery confirmation payload.' });
      return;
    }
    const confirmToken =
      parsedBody.data.confirmToken ||
      (typeof req.query.token === 'string' ? req.query.token : undefined) ||
      (typeof req.headers['x-delivery-token'] === 'string' ? req.headers['x-delivery-token'] : undefined);

    const [customerSession, adminSession] = await Promise.all([
      resolveSessionFromRequest(req, 'customer'),
      resolveSessionFromRequest(req, 'admin'),
    ]);
    let authorizedAdmin = null;
    if (adminSession) {
      const admin = await adminUserRepository.findById(adminSession.subjectId);
      if (admin && admin.active && hasPermission(admin.role, 'orders:write')) {
        authorizedAdmin = admin;
      }
    }

    const result = await orderService.confirmDeliveryByCustomer({
      orderNumber: num,
      baseUrl: getSafeBaseUrl(req),
      confirmToken,
      customerSession,
      adminUser: authorizedAdmin,
    });
    res.json(result);
  }),
};
