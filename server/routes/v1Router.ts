/**
 * Canonical Versioned API Router (`/api/v1/*`) & Backward-Compatible Legacy Adapter (`/api/*`)
 * (`server/routes/v1Router.ts`)
 */
import express, { type NextFunction, type Request, type Response, Router } from 'express';
import { adminController } from '../controllers/adminController';
import { authController } from '../controllers/authController';
import { orderController } from '../controllers/orderController';
import { storefrontController } from '../controllers/storefrontController';
import { requireAdmin, requireCustomer } from '../middleware/auth';

export interface RouteRateLimiters {
  authLimiter: (req: Request, res: Response, next: NextFunction) => void;
  writeLimiter: (req: Request, res: Response, next: NextFunction) => void;
  trackLimiter: (req: Request, res: Response, next: NextFunction) => void;
}

export function createBusinessApiRouter(
  limiters: RouteRateLimiters,
  options: { legacyMode?: boolean } = {},
): Router {
  const router = Router();
  const { authLimiter, writeLimiter, trackLimiter } = limiters;

  if (options.legacyMode) {
    router.use((req, res, next) => {
      res.setHeader('X-API-Version', 'v1-compat');
      res.setHeader('X-Canonical-Path', `/api/v1${req.path}`);
      next();
    });
  } else {
    router.use((_req, res, next) => {
      res.setHeader('X-API-Version', 'v1');
      next();
    });
  }

  // Health & Diagnostics
  if (options.legacyMode) {
    router.get('/health', storefrontController.getLegacyHealth);
  } else {
    router.get('/health', storefrontController.getV1Health);
  }
  router.get('/admin/system-health', requireAdmin('analytics:read'), adminController.getSystemHealth);

  // Public Storefront & Catalog
  router.get('/storefront/bootstrap', storefrontController.getBootstrap);
  router.get('/products', storefrontController.listProducts);
  router.get('/products/:slug', storefrontController.getProductDetail);
  router.post('/products/:id/reviews', writeLimiter, storefrontController.submitReview);

  // Attribution & Behavior Tracking
  router.post('/track/visit', trackLimiter, storefrontController.recordVisit);
  router.post('/track/event', trackLimiter, storefrontController.recordEvent);

  // Customer Auth & Account
  router.post('/auth/register', authLimiter, authController.registerCustomer);
  router.post('/auth/login', authLimiter, authController.loginCustomer);
  router.post('/auth/firebase-session', authLimiter, authController.exchangeFirebaseSession);
  router.post('/auth/logout', authController.logout);
  router.post('/auth/forgot-password', authLimiter, authController.forgotPassword);
  router.post('/auth/reset-password', authLimiter, authController.resetPassword);
  router.get('/auth/me', requireCustomer, authController.getCustomerMe);
  router.put('/auth/wishlist', requireCustomer, authController.updateCustomerWishlist);
  router.put('/auth/addresses', requireCustomer, authController.updateCustomerAddresses);
  router.put('/auth/profile', requireCustomer, authController.updateCustomerProfile);

  // Coupons, Orders, Tracking & Newsletter
  router.post('/coupons/validate', writeLimiter, storefrontController.validateCoupon);
  router.post('/orders', writeLimiter, orderController.createOrder);
  router.get('/orders/track/:orderNumber', authLimiter, orderController.trackOrder);
  router.post('/orders/:orderNumber/confirm-delivery', writeLimiter, orderController.confirmDelivery);
  router.post('/newsletter', writeLimiter, storefrontController.subscribeNewsletter);

  // Admin Authentication
  router.get('/admin/auth/status', authController.getAdminAuthStatus);
  router.post('/admin/auth/claim', authLimiter, authController.claimSuperAdmin);
  router.post('/admin/auth/login', authLimiter, authController.loginAdmin);
  router.post('/admin/auth/logout', authController.logout);
  router.get('/admin/auth/me', requireAdmin(), authController.getAdminMe);

  // Protected Admin Analytics
  router.get('/admin/analytics/overview', requireAdmin('analytics:read'), adminController.getOverviewAnalytics);
  router.get('/admin/analytics/traffic', requireAdmin('analytics:read'), adminController.getTrafficAnalytics);
  router.get('/admin/analytics/behavior', requireAdmin('analytics:read'), adminController.getBehaviorAnalytics);
  router.get('/admin/analytics/variants', requireAdmin('analytics:read'), adminController.getVariantAnalytics);

  // Protected Admin Catalog & Uploads
  router.get('/admin/catalog', requireAdmin('analytics:read'), adminController.getCatalog);
  router.post(
    '/admin/uploads',
    writeLimiter,
    requireAdmin('products:write'),
    express.json({ limit: '8mb' }),
    adminController.uploadImage,
  );
  router.post('/admin/products', requireAdmin('products:write'), adminController.createProduct);
  router.put('/admin/products/:id', requireAdmin('products:write'), adminController.updateProduct);
  router.delete('/admin/products/:id', requireAdmin('products:write'), adminController.deleteProduct);

  router.get('/admin/categories', requireAdmin('analytics:read'), adminController.listCategories);
  router.post('/admin/categories', requireAdmin('categories:write'), adminController.createCategory);
  router.put('/admin/categories/:id', requireAdmin('categories:write'), adminController.updateCategory);
  router.delete('/admin/categories/:id', requireAdmin('categories:write'), adminController.deleteCategory);

  // Protected Admin Orders & Inventory
  router.get('/admin/orders', requireAdmin('orders:read'), adminController.listOrders);
  router.patch('/admin/orders/:id/status', requireAdmin('orders:write'), adminController.updateOrderStatus);
  router.patch('/admin/orders/:id/payment', requireAdmin('payments:verify'), adminController.verifyOrderPayment);
  router.get('/admin/inventory', requireAdmin('analytics:read'), adminController.getInventory);
  router.post('/admin/inventory/adjust', requireAdmin('inventory:write'), adminController.adjustInventory);

  // Protected Admin Customers
  router.get('/admin/customers', requireAdmin('customers:read'), adminController.listCustomers);
  router.patch('/admin/customers/:id', requireAdmin('customers:write'), adminController.updateCustomer);

  // Protected Admin Marketing
  router.get('/admin/marketing', requireAdmin('analytics:read'), adminController.getMarketing);
  router.post('/admin/coupons', requireAdmin('marketing:write'), adminController.createCoupon);
  router.put('/admin/coupons/:id', requireAdmin('marketing:write'), adminController.updateCoupon);
  router.patch('/admin/coupons/:id', requireAdmin('marketing:write'), adminController.toggleCoupon);
  router.delete('/admin/coupons/:id', requireAdmin('marketing:write'), adminController.deleteCoupon);
  router.post('/admin/campaigns', requireAdmin('marketing:write'), adminController.createCampaign);
  router.post(
    '/admin/abandoned-carts/:sessionId/recover',
    requireAdmin('marketing:write'),
    adminController.recoverAbandonedCart,
  );

  // Protected Admin Reviews
  router.get('/admin/reviews', requireAdmin('reviews:read'), adminController.listReviews);
  router.patch('/admin/reviews/:id', requireAdmin('reviews:write'), adminController.moderateReview);

  // Protected Admin Settings, Contact, Announcements, Popups, Email Test, RBAC Team & Reports
  router.get('/admin/contact', requireAdmin('analytics:read'), adminController.getContact);
  router.put('/admin/contact', requireAdmin('settings:write'), adminController.updateContact);
  router.get('/admin/announcements', requireAdmin('analytics:read'), adminController.getAnnouncement);
  router.put('/admin/announcements', requireAdmin('marketing:write'), adminController.updateAnnouncement);
  router.get('/admin/popups', requireAdmin('analytics:read'), adminController.listPopups);
  router.patch('/admin/popups/global', requireAdmin('marketing:write'), adminController.setPopupGlobal);
  router.post('/admin/popups', requireAdmin('marketing:write'), adminController.createPopup);
  router.put('/admin/popups/:id', requireAdmin('marketing:write'), adminController.updatePopup);
  router.delete('/admin/popups/:id', requireAdmin('marketing:write'), adminController.deletePopup);

  router.get('/admin/settings', requireAdmin('analytics:read'), adminController.getSettings);
  router.put('/admin/settings', requireAdmin('settings:write'), adminController.updateSettings);
  router.post('/admin/email/test', requireAdmin('settings:write'), adminController.sendTestEmail);
  router.post('/admin/team', requireAdmin('team:write'), adminController.createTeamMember);
  router.get('/admin/reports/export', requireAdmin('reports:export'), adminController.exportReport);

  return router;
}
