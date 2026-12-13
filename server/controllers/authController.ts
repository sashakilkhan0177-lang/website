/**
 * Customer & Admin Authentication Controllers (`server/controllers/authController.ts`)
 */
import { z } from 'zod';
import {
  clearAdminSessionCookie,
  clearCustomerSessionCookie,
  revokePersistedSession,
  setAdminSessionCookie,
  setCustomerSessionCookie,
  stripDollarKeys,
} from '../security';
import { authService } from '../services/authService';
import type { AuthenticatedAdminRequest, AuthenticatedCustomerRequest } from '../types';
import { asyncHandler, getSafeBaseUrl, HttpError, toPublicAdmin } from '../utils';
import {
  addressSchema,
  changePasswordSchema,
  claimAdminSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
} from '../validators';

export const authController = {
  registerCustomer: asyncHandler(async (req, res) => {
    const parsed = registerSchema.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: 'Please fill all registration fields validly (password min 6 chars).' });
      return;
    }
    const result = await authService.registerCustomer(parsed.data, getSafeBaseUrl(req));
    setCustomerSessionCookie(req, res, result.token);
    res.status(201).json(result);
  }),

  loginCustomer: asyncHandler(async (req, res) => {
    const parsed = loginSchema.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid email and password.' });
      return;
    }
    try {
      const result = await authService.loginCustomer(parsed.data, req.ip || 'unknown');
      setCustomerSessionCookie(req, res, result.token);
      res.json(result);
    } catch (err) {
      if (err instanceof HttpError && err.statusCode === 429) {
        const retry = (err.details as { retryAfterSeconds?: number } | undefined)?.retryAfterSeconds;
        if (retry) res.setHeader('Retry-After', String(retry));
      }
      throw err;
    }
  }),

  logout: asyncHandler(async (req, res) => {
    await revokePersistedSession(req);
    clearAdminSessionCookie(req, res);
    clearCustomerSessionCookie(req, res);
    res.json({ ok: true });
  }),

  forgotPassword: asyncHandler(async (req, res) => {
    const result = await authService.forgotPassword(
      String(req.body?.email || ''),
      getSafeBaseUrl(req),
    );
    res.json(result);
  }),

  resetPassword: asyncHandler(async (req, res) => {
    const parsed = resetPasswordSchema.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: 'Provide a valid email, reset token, and new password (min 6 chars).' });
      return;
    }
    const result = await authService.resetPassword(parsed.data);
    res.json(result);
  }),

  changePassword: asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedCustomerRequest).customerUser;
    const parsed = changePasswordSchema.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: 'Provide your current password and a new password (min 6 chars).' });
      return;
    }
    const result = await authService.changeCustomerPassword(user, parsed.data);
    setCustomerSessionCookie(req, res, result.token);
    res.json(result);
  }),

  getCustomerMe: asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedCustomerRequest).customerUser;
    const result = await authService.getCustomerMe(user);
    res.json(result);
  }),

  getCustomerWishlist: asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedCustomerRequest).customerUser;
    res.json({ wishlistProductIds: user.wishlistProductIds || [] });
  }),

  updateCustomerWishlist: asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedCustomerRequest).customerUser;
    const ids = Array.isArray(req.body?.productIds)
      ? req.body.productIds.filter((x: unknown): x is string => typeof x === 'string')
      : [];
    const result = await authService.updateCustomerWishlist(user, ids);
    res.json(result);
  }),

  updateCustomerAddresses: asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedCustomerRequest).customerUser;
    const parsed = z.array(addressSchema).max(10).safeParse(stripDollarKeys(req.body?.addresses));
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide valid shipping address details.' });
      return;
    }
    const result = await authService.updateCustomerAddresses(user, parsed.data);
    res.json(result);
  }),

  updateCustomerProfile: asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedCustomerRequest).customerUser;
    const body = stripDollarKeys(req.body || {}) as { name?: string; phone?: string };
    const result = await authService.updateCustomerProfile(user, body);
    res.json(result);
  }),

  // Admin Auth
  getAdminAuthStatus: asyncHandler(async (_req, res) => {
    const result = await authService.getAdminAuthStatus();
    res.json(result);
  }),

  claimSuperAdmin: asyncHandler(async (req, res) => {
    const parsed = claimAdminSchema.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: 'Provide a valid admin email and a password of at least 8 characters.' });
      return;
    }
    const result = await authService.claimSuperAdmin(
      parsed.data,
      String(req.headers['user-agent'] || ''),
    );
    setAdminSessionCookie(req, res, result.token);
    res.json(result);
  }),

  loginAdmin: asyncHandler(async (req, res) => {
    const parsed = loginSchema.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid email and password.' });
      return;
    }
    try {
      const result = await authService.loginAdmin(
        parsed.data,
        req.ip || 'unknown',
        String(req.headers['user-agent'] || ''),
      );
      setAdminSessionCookie(req, res, result.token);
      res.json(result);
    } catch (err) {
      if (err instanceof HttpError && err.statusCode === 429) {
        const retry = (err.details as { retryAfterSeconds?: number } | undefined)?.retryAfterSeconds;
        if (retry) res.setHeader('Retry-After', String(retry));
      }
      throw err;
    }
  }),

  getAdminMe: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    res.json({ admin: toPublicAdmin(admin) });
  }),
};
