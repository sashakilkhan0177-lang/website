/**
 * Brelvano Repository Registry (`server/repositories/index.ts`)
 * Exports all 19+ dedicated Mongoose repositories and storage mode helpers.
 */
export {
  resolveActiveStorageMode,
  assertDatabaseAvailable,
  withConcurrencyLock,
  type ActiveStorageMode,
} from './storageMode';

export {
  userRepository,
  adminUserRepository,
  categoryRepository,
  subcategoryRepository,
  productRepository,
  wishlistRepository,
  addressRepository,
} from './coreRepositories';

export {
  orderRepository,
  paymentRepository,
  couponRepository,
  reviewRepository,
  cartRepository,
  inventoryTransactionRepository,
  campaignRepository,
} from './commerceRepositories';

export {
  notificationRepository,
  auditLogRepository,
  storeSettingsRepository,
  deviceTokenRepository,
  sessionRepository,
  mobileApiKeyRepository,
  analyticsRepository,
  newsletterRepository,
  loginHistoryRepository,
  systemMetaRepository,
  popupRepository,
  passwordResetRepository,
  mediaRepository,
  type PersistedSessionDoc,
} from './opsRepositories';

export {
  comboRepository,
  wholesalerRepository,
  purchaseRepository,
  supplierPaymentRepository,
  purchaseLotRepository,
  orderStatusHistoryRepository,
} from './erpRepositories';

export const BRELVANO_REPOSITORIES = {
  users: 'userRepository',
  products: 'productRepository',
  categories: 'categoryRepository',
  subcategories: 'subcategoryRepository',
  orders: 'orderRepository',
  payments: 'paymentRepository',
  coupons: 'couponRepository',
  reviews: 'reviewRepository',
  wishlists: 'wishlistRepository',
  addresses: 'addressRepository',
  notifications: 'notificationRepository',
  auditLogs: 'auditLogRepository',
  carts: 'cartRepository',
  inventoryTransactions: 'inventoryTransactionRepository',
  campaigns: 'campaignRepository',
  storeSettings: 'storeSettingsRepository',
  popups: 'popupRepository',
  deviceTokens: 'deviceTokenRepository',
  sessions: 'sessionRepository',
  mobileApiKeys: 'mobileApiKeyRepository',
} as const;

export const BRELVANO_ERP_REPOSITORIES = {
  combos: 'comboRepository',
  wholesalers: 'wholesalerRepository',
  purchases: 'purchaseRepository',
  supplierPayments: 'supplierPaymentRepository',
  purchaseLots: 'purchaseLotRepository',
  orderStatusHistory: 'orderStatusHistoryRepository',
} as const;
