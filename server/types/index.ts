/**
 * Backend-only TypeScript Types (`server/types/index.ts`)
 */
import type { Request } from 'express';
import type { AdminUser, CustomerUser } from '../../src/shared/types';

export interface AuthenticatedAdminRequest extends Request {
  adminUser: AdminUser;
  requestId?: string;
}

export interface AuthenticatedCustomerRequest extends Request {
  customerUser: CustomerUser;
  requestId?: string;
}

export interface PaginationParams {
  page: number;
  limit: number;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
  };
}

export interface ProductQueryFilter {
  q?: string;
  category?: string;
  subcategory?: string;
  brand?: string;
  size?: string;
  color?: string;
  minPrice?: number;
  maxPrice?: number;
  minRating?: number;
  status?: 'Active' | 'Draft' | 'Archived' | 'all';
  sort?: 'featured' | 'price_asc' | 'price_desc' | 'rating' | 'newest';
  page?: number;
  limit?: number;
}

export interface PaymentRecord {
  id: string;
  orderId: string;
  orderNumber: string;
  idempotencyKey: string;
  provider: 'Cash on Delivery' | 'bKash' | 'Nagad' | 'Card';
  amount: number;
  currency: string;
  status: 'Unpaid' | 'Pending Verification' | 'Paid' | 'Failed' | 'Refunded';
  providerTransactionId?: string;
  verifiedOnServer: boolean;
  verifiedAt?: string;
  verifiedBy?: string;
  auditNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SubcategoryRecord {
  id: string;
  categoryId: string;
  name: string;
  slug: string;
  status: 'Active' | 'Inactive';
  displayOrder: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface WishlistRecord {
  userId: string;
  productIds: string[];
  updatedAt: string;
}

export interface AddressDocument {
  id: string;
  userId: string;
  label: string;
  isDefault: boolean;
  fullName: string;
  phone: string;
  email: string;
  district: string;
  area: string;
  streetAddress: string;
  postalCode?: string;
  createdAt: string;
  updatedAt: string;
}
