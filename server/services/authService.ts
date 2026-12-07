/**
 * Authentication & Account Service (`server/services/authService.ts`)
 *
 * Handles Customer auth, Firebase ID token session exchange, password recovery,
 * profile/wishlist/address persistence, and Admin first-run claim + RBAC login.
 */
import crypto from 'crypto';
import type { AdminRole, CustomerUser, ShippingAddress } from '../../src/shared/types';
import {
  sendAdminNotificationEmail,
  sendPasswordResetEmail,
  sendWelcomeEmail,
  verifyFirebaseIdToken,
} from '../integrations';
import {
  addressRepository,
  adminUserRepository,
  auditLogRepository,
  loginHistoryRepository,
  notificationRepository,
  orderRepository,
  storeSettingsRepository,
  systemMetaRepository,
  userRepository,
  wishlistRepository,
} from '../repositories';
import {
  createSession,
  hashPassword,
  revokeSessionsForSubject,
  safeEqualString,
  verifyPassword,
} from '../security';
import { HttpError, toPublicAdmin, toPublicCustomer } from '../utils';
import { loginAttemptGuard } from './orderLifecycle';

const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;
const passwordResetTokens = new Map<string, { tokenHash: string; expiresAt: number }>();

function hashResetToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export const authService = {
  async registerCustomer(
    payload: { name: string; email: string; phone: string; password: string },
    baseUrl: string,
  ) {
    const email = payload.email.trim().toLowerCase();
    const existing = await userRepository.findByEmail(email);
    if (existing) {
      throw new HttpError(409, 'An account with this email already exists.');
    }

    const now = new Date().toISOString();
    const user: CustomerUser = {
      id: `usr-${crypto.randomUUID().slice(0, 8)}`,
      name: payload.name.trim(),
      email,
      phone: payload.phone.trim(),
      passwordHash: hashPassword(payload.password),
      status: 'Active',
      group: 'Standard',
      wishlistProductIds: [],
      addresses: [],
      createdAt: now,
      lastLoginAt: now,
    };

    const created = await userRepository.create(user);
    const settings = await storeSettingsRepository.get();

    const [welcomeRes, adminAlertRes] = await Promise.all([
      sendWelcomeEmail({ name: created.name, email: created.email }, settings, baseUrl),
      sendAdminNotificationEmail(
        {
          type: 'new_customer',
          customerName: created.name,
          customerEmail: created.email,
          customerPhone: created.phone,
        },
        settings,
        baseUrl,
      ),
    ]);

    await Promise.all([
      notificationRepository.record({
        id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
        channel: 'Email',
        category: 'Account',
        recipient: welcomeRes.recipient,
        subject: welcomeRes.subject,
        message: welcomeRes.textBody,
        status: welcomeRes.status,
        provider: 'resend',
        messageId: welcomeRes.messageId,
        error: welcomeRes.error,
        createdAt: welcomeRes.sentAt,
      }),
      notificationRepository.record({
        id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
        channel: 'Email',
        category: 'Admin Alert',
        recipient: adminAlertRes.recipient,
        subject: adminAlertRes.subject,
        message: adminAlertRes.textBody,
        status: adminAlertRes.status,
        provider: 'resend',
        messageId: adminAlertRes.messageId,
        error: adminAlertRes.error,
        createdAt: adminAlertRes.sentAt,
      }),
    ]);

    const session = createSession({ subjectId: created.id, email: created.email, kind: 'customer' });
    return {
      token: session.token,
      user: toPublicCustomer(created),
      emailStatus: welcomeRes.status,
    };
  },

  async loginCustomer(payload: { email: string; password: string }, clientIp: string) {
    const email = payload.email.trim().toLowerCase();
    const lockout = loginAttemptGuard.check(`customer:${email}`, clientIp);
    if (lockout.blocked) {
      throw new HttpError(
        429,
        `Too many failed login attempts. Please try again in ${lockout.retryAfterSeconds} seconds.`,
        'RATE_LOCKED',
        { retryAfterSeconds: lockout.retryAfterSeconds },
      );
    }

    const user = await userRepository.findByEmail(email);
    if (!user || !verifyPassword(payload.password, user.passwordHash)) {
      loginAttemptGuard.recordFailure(`customer:${email}`, clientIp);
      throw new HttpError(401, 'Invalid email or password.');
    }
    if (user.status === 'Suspended') {
      throw new HttpError(403, 'This customer account is suspended. Please contact support.');
    }

    loginAttemptGuard.recordSuccess(`customer:${email}`, clientIp);
    const updated =
      (await userRepository.updateById(user.id, { lastLoginAt: new Date().toISOString() })) || user;
    const session = createSession({ subjectId: updated.id, email: updated.email, kind: 'customer' });
    return { token: session.token, user: toPublicCustomer(updated) };
  },

  async exchangeFirebaseSession(rawIdToken: string) {
    const token = rawIdToken.trim();
    if (!token) throw new HttpError(400, 'Firebase ID token is required.');

    const verified = await verifyFirebaseIdToken(token);
    if (!verified) throw new HttpError(401, 'Invalid or expired Firebase authentication token.');

    const email = verified.email.toLowerCase();
    const now = new Date().toISOString();
    let user = await userRepository.findByEmail(email);

    if (!user) {
      user = await userRepository.create({
        id: `usr-${crypto.randomUUID().slice(0, 8)}`,
        name: verified.name?.trim() || email.split('@')[0] || 'Brelvano Customer',
        email,
        phone: '',
        passwordHash: hashPassword(crypto.randomBytes(24).toString('hex')),
        status: 'Active',
        group: 'Standard',
        wishlistProductIds: [],
        addresses: [],
        createdAt: now,
        lastLoginAt: now,
      });
    } else if (user.status === 'Suspended') {
      throw new HttpError(403, 'This customer account is suspended. Please contact support.');
    } else {
      user = (await userRepository.updateById(user.id, { lastLoginAt: now })) || user;
    }

    const session = createSession({ subjectId: user.id, email: user.email, kind: 'customer' });
    return {
      token: session.token,
      user: toPublicCustomer(user),
      firebaseUid: verified.uid,
      emailVerified: verified.emailVerified,
    };
  },

  async forgotPassword(rawEmail: string, baseUrl: string) {
    const email = rawEmail.trim().toLowerCase();
    if (!email || !email.includes('@')) {
      throw new HttpError(400, 'Enter a valid email address.');
    }
    const user = await userRepository.findByEmail(email);
    if (user) {
      const rawToken = crypto.randomBytes(32).toString('hex');
      passwordResetTokens.set(email, {
        tokenHash: hashResetToken(rawToken),
        expiresAt: Date.now() + PASSWORD_RESET_TTL_MS,
      });
      const settings = await storeSettingsRepository.get();
      const resetUrl = `${baseUrl}/account?resetToken=${encodeURIComponent(rawToken)}&email=${encodeURIComponent(user.email)}`;
      const resetRes = await sendPasswordResetEmail(
        { name: user.name, email: user.email },
        resetUrl,
        30,
        settings,
      );
      await notificationRepository.record({
        id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
        channel: 'Email',
        category: 'Password Reset',
        recipient: resetRes.recipient,
        subject: resetRes.subject,
        message: resetRes.textBody,
        status: resetRes.status,
        provider: 'resend',
        messageId: resetRes.messageId,
        error: resetRes.error,
        createdAt: resetRes.sentAt,
      });
    }
    return {
      ok: true,
      message: 'If an account matches that email, password recovery instructions have been sent.',
    };
  },

  async resetPassword(payload: { email: string; token: string; newPassword: string }) {
    const email = payload.email.trim().toLowerCase();
    const entry = passwordResetTokens.get(email);
    if (!entry || Date.now() > entry.expiresAt) {
      passwordResetTokens.delete(email);
      throw new HttpError(400, 'This password reset link is invalid or has expired.');
    }
    const candidateHash = hashResetToken(payload.token.trim());
    if (!safeEqualString(candidateHash, entry.tokenHash)) {
      throw new HttpError(400, 'This password reset link is invalid or has expired.');
    }
    const user = await userRepository.findByEmail(email);
    if (!user) {
      passwordResetTokens.delete(email);
      throw new HttpError(400, 'This password reset link is invalid or has expired.');
    }
    await userRepository.updateById(user.id, { passwordHash: hashPassword(payload.newPassword) });
    passwordResetTokens.delete(email);
    revokeSessionsForSubject(user.id);
    return {
      ok: true,
      message: 'Your password has been updated. Please sign in with your new password.',
    };
  },

  async getCustomerMe(user: CustomerUser) {
    const orders = await orderRepository.findForCustomer(user.id, user.email);
    return { user: toPublicCustomer(user), orders };
  },

  async updateCustomerWishlist(user: CustomerUser, productIds: string[]) {
    const rec = await wishlistRepository.setForUser(user.id, productIds);
    return { wishlistProductIds: rec.productIds };
  },

  async updateCustomerAddresses(user: CustomerUser, addresses: ShippingAddress[]) {
    await addressRepository.replaceForUser(user.id, addresses);
    const refreshed = (await userRepository.findById(user.id)) || { ...user, addresses };
    return { user: toPublicCustomer(refreshed), addresses: refreshed.addresses };
  },

  async updateCustomerProfile(user: CustomerUser, payload: { name?: string; phone?: string }) {
    const patch: Partial<CustomerUser> = {};
    if (typeof payload.name === 'string' && payload.name.trim().length >= 2) {
      patch.name = payload.name.trim().slice(0, 100);
    }
    if (typeof payload.phone === 'string' && payload.phone.trim().length >= 6) {
      patch.phone = payload.phone.trim().slice(0, 30);
    }
    const updated = (await userRepository.updateById(user.id, patch)) || user;
    return { user: toPublicCustomer(updated) };
  },

  // Admin Auth
  async getAdminAuthStatus() {
    const envEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const envPassword = process.env.ADMIN_PASSWORD || '';
    const envCredentialsSet = Boolean(envEmail && envPassword);
    const envPasscodeSet = Boolean((process.env.ADMIN_PASSCODE || '').trim());
    const [superAdmin, meta] = await Promise.all([
      adminUserRepository.findSuperAdmin(),
      systemMetaRepository.get(),
    ]);
    const claimed =
      envCredentialsSet || envPasscodeSet || Boolean(meta.adminClaimed && superAdmin?.passwordHash);
    return {
      needsSetup: !claimed,
      envPasscodeSet: envPasscodeSet || envCredentialsSet,
      envCredentialsSet,
      // Never expose ADMIN_EMAIL from .env before authentication
      defaultEmail: envCredentialsSet ? '' : superAdmin?.email || 'brelvanofashion@gmail.com',
    };
  },

  async claimSuperAdmin(
    payload: { email: string; password: string; name?: string },
    userAgent: string,
  ) {
    const envEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const envPassword = process.env.ADMIN_PASSWORD || '';
    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    const [superAdmin, meta] = await Promise.all([
      adminUserRepository.findSuperAdmin(),
      systemMetaRepository.get(),
    ]);
    if (
      (envEmail && envPassword) ||
      envPasscode ||
      (meta.adminClaimed && superAdmin?.passwordHash)
    ) {
      throw new HttpError(403, 'Admin access has already been configured. Please sign in.');
    }

    const email = payload.email.trim().toLowerCase();
    const now = new Date().toISOString();
    let target = superAdmin;
    if (!target) {
      target = await adminUserRepository.create({
        id: `adm-${crypto.randomUUID().slice(0, 8)}`,
        name: payload.name?.trim() || 'Brelvano Super Admin',
        email,
        role: 'Super Admin',
        passwordHash: hashPassword(payload.password),
        active: true,
        createdAt: now,
        lastLoginAt: now,
      });
    } else {
      target = (await adminUserRepository.updateById(target.id, {
        email,
        ...(payload.name ? { name: payload.name.trim() } : {}),
        passwordHash: hashPassword(payload.password),
        lastLoginAt: now,
      }))!;
    }

    await Promise.all([
      systemMetaRepository.setAdminClaimed(true),
      loginHistoryRepository.record({
        id: `lh-${crypto.randomUUID().slice(0, 8)}`,
        email,
        role: target.role,
        success: true,
        timestamp: now,
        userAgent: userAgent.slice(0, 120),
      }),
      auditLogRepository.record({
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        adminEmail: email,
        adminRole: target.role,
        action: 'ADMIN_CLAIMED',
        target: 'Super Admin Credentials Initialized',
        timestamp: now,
      }),
    ]);

    const session = createSession({
      subjectId: target.id,
      email: target.email,
      kind: 'admin',
      role: target.role,
    });
    return { token: session.token, admin: toPublicAdmin(target) };
  },

  async loginAdmin(
    payload: { email: string; password: string },
    clientIp: string,
    userAgent: string,
  ) {
    const email = payload.email.trim().toLowerCase();
    const lockout = loginAttemptGuard.check(`admin:${email}`, clientIp);
    if (lockout.blocked) {
      throw new HttpError(
        429,
        `Too many failed admin login attempts. Please wait ${lockout.retryAfterSeconds} seconds.`,
        'RATE_LOCKED',
        { retryAfterSeconds: lockout.retryAfterSeconds },
      );
    }

    const envEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const envPassword = process.env.ADMIN_PASSWORD || '';
    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    const now = new Date().toISOString();

    let admin = await adminUserRepository.findByEmail(email);
    if (admin && !admin.active) admin = null;

    let valid = false;

    // 1. Primary .env ADMIN_EMAIL + ADMIN_PASSWORD verification (never hardcoded)
    if (envEmail && envPassword) {
      const emailOk = safeEqualString(email, envEmail);
      const passOk = safeEqualString(payload.password, envPassword);
      if (emailOk && passOk) {
        if (!admin) {
          const existingSuper = await adminUserRepository.findSuperAdmin();
          if (existingSuper && existingSuper.email.toLowerCase() === envEmail) {
            admin = existingSuper;
          } else {
            admin = await adminUserRepository.create({
              id: `adm-env-${crypto.randomUUID().slice(0, 8)}`,
              name: 'Brelvano Super Admin',
              email: envEmail,
              role: 'Super Admin',
              passwordHash: '',
              active: true,
              createdAt: now,
              lastLoginAt: now,
            });
          }
        }
        valid = Boolean(admin && admin.active);
      }
    }

    // 2. Fallback to DB team member passwordHash or legacy ADMIN_PASSCODE
    if (!valid) {
      if (envPasscode && safeEqualString(payload.password, envPasscode)) {
        if (!admin) {
          const superAdmin = await adminUserRepository.findSuperAdmin();
          if (superAdmin && superAdmin.active) admin = superAdmin;
        }
        valid = Boolean(admin);
      } else if (admin && admin.passwordHash) {
        valid = verifyPassword(payload.password, admin.passwordHash);
      }
    }

    await loginHistoryRepository.record({
      id: `lh-${crypto.randomUUID().slice(0, 8)}`,
      email,
      role: admin?.role || 'Unknown',
      success: valid,
      timestamp: now,
      userAgent: userAgent.slice(0, 120),
    });

    if (!valid || !admin) {
      loginAttemptGuard.recordFailure(`admin:${email}`, clientIp);
      throw new HttpError(401, 'Invalid admin credentials.');
    }

    loginAttemptGuard.recordSuccess(`admin:${email}`, clientIp);
    const updatedAdmin = (await adminUserRepository.updateById(admin.id, { lastLoginAt: now })) || admin;
    const session = createSession({
      subjectId: updatedAdmin.id,
      email: updatedAdmin.email,
      kind: 'admin',
      role: updatedAdmin.role,
    });
    return { token: session.token, admin: toPublicAdmin(updatedAdmin) };
  },

  async createAdminTeamMember(
    payload: { name: string; email: string; role: AdminRole; password: string },
    actor: { email: string; role: AdminRole },
  ) {
    const email = payload.email.trim().toLowerCase();
    const existing = await adminUserRepository.findByEmail(email);
    if (existing) {
      throw new HttpError(409, 'An admin user with this email already exists.');
    }
    const now = new Date().toISOString();
    const member = await adminUserRepository.create({
      id: `adm-${crypto.randomUUID().slice(0, 8)}`,
      name: payload.name.trim(),
      email,
      role: payload.role,
      passwordHash: hashPassword(payload.password),
      active: true,
      createdAt: now,
    });
    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: actor.email,
      adminRole: actor.role,
      action: 'ADMIN_USER_CREATED',
      target: `${email} (${member.role})`,
      timestamp: now,
    });
    return { member: toPublicAdmin(member) };
  },
};
