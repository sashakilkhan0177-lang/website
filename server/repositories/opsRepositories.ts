/**
 * Operational & Platform Repositories (`server/repositories/opsRepositories.ts`)
 *
 * Covers:
 * 15. Notifications (`notifications`)
 * 16. Audit Logs (`auditLogs`)
 * 17. Store Settings (`storeSettings`)
 * 18. Device Tokens (`deviceTokens`)
 * 19. Sessions (`sessions`)
 * 20. Mobile API Keys (`mobileApiKeys`)
 * Plus operational analytics/newsletter/loginHistory/systemMeta repositories
 */

import type {
  AdminActivityLog,
  AnalyticsEvent,
  LoginHistoryEntry,
  MobileAppClientKey,
  MobileDeviceRegistration,
  NewsletterSubscriber,
  NotificationRecord,
  PopupCampaign,
  StoreSettings,
  TrafficEvent,
} from '../../src/shared/types';
import { db, type MediaAssetRecord, type PasswordResetTokenRecord } from '../db';
import {
  AnalyticsEventModel,
  AuditLogModel,
  DeviceTokenModel,
  LoginHistoryModel,
  MediaAssetModel,
  MobileApiKeyModel,
  NewsletterSubscriberModel,
  NotificationModel,
  PasswordResetTokenModel,
  PopupCampaignModel,
  SessionModel,
  StoreSettingsModel,
  SystemMetaModel,
  TrafficEventModel,
} from '../models';
import { assertDatabaseAvailable } from './storageMode';

function stripMongoInternal<T>(doc: unknown): T {
  if (!doc || typeof doc !== 'object') return doc as T;
  const obj = { ...(doc as Record<string, unknown>) };
  delete obj._id;
  delete obj.__v;
  if (obj.createdAt instanceof Date) obj.createdAt = obj.createdAt.toISOString();
  if (obj.updatedAt instanceof Date) obj.updatedAt = obj.updatedAt.toISOString();
  if (obj.timestamp instanceof Date) obj.timestamp = obj.timestamp.toISOString();
  return obj as T;
}

// ============================================================================
// 15. NOTIFICATION REPOSITORY (`notifications`)
// ============================================================================
export const notificationRepository = {
  async findRecent(options: { channel?: string; limit?: number } = {}): Promise<NotificationRecord[]> {
    const mode = assertDatabaseAvailable();
    const limit = options.limit || 50;
    if (mode === 'mongodb') {
      const filter = options.channel ? { channel: options.channel } : {};
      const docs = await NotificationModel.find(filter).sort({ createdAt: -1 }).limit(limit).lean();
      return docs.map((d) => stripMongoInternal<NotificationRecord>(d));
    }
    let list = [...db.devState.notifications];
    if (options.channel) list = list.filter((n) => n.channel === options.channel);
    return list.slice(0, limit);
  },

  async findDeliveryEmailForOrder(
    customerEmail: string,
    orderNumber: string,
  ): Promise<NotificationRecord | null> {
    const cleanEmail = customerEmail.trim().toLowerCase();
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await NotificationModel.findOne({
        channel: 'Email',
        category: 'Delivery',
        recipient: new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
        subject: { $regex: orderNumber, $options: 'i' },
      })
        .sort({ createdAt: -1 })
        .lean();
      return doc ? stripMongoInternal<NotificationRecord>(doc) : null;
    }
    return (
      db.devState.notifications.find(
        (n) =>
          n.channel === 'Email' &&
          n.category === 'Delivery' &&
          n.recipient.toLowerCase() === cleanEmail &&
          n.subject.includes(orderNumber),
      ) || null
    );
  },

  async record(notification: NotificationRecord): Promise<NotificationRecord> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const created = await NotificationModel.create({
        ...notification,
        createdAt: new Date(notification.createdAt),
      });
      return stripMongoInternal<NotificationRecord>(created.toObject());
    }
    db.devState.notifications.unshift(notification);
    if (db.devState.notifications.length > 200) db.devState.notifications.length = 200;
    db.persistDevStore();
    return notification;
  },
};

// ============================================================================
// 16. AUDIT LOG REPOSITORY (`auditLogs`)
// ============================================================================
export const auditLogRepository = {
  async findRecent(limit = 60): Promise<AdminActivityLog[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const docs = await AuditLogModel.find({}).sort({ timestamp: -1 }).limit(limit).lean();
      return docs.map((d) => stripMongoInternal<AdminActivityLog>(d));
    }
    return db.devState.adminActivityLogs.slice(0, limit);
  },

  async record(entry: AdminActivityLog): Promise<AdminActivityLog> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const created = await AuditLogModel.create({
        ...entry,
        timestamp: new Date(entry.timestamp),
      });
      return stripMongoInternal<AdminActivityLog>(created.toObject());
    }
    db.devState.adminActivityLogs.unshift(entry);
    if (db.devState.adminActivityLogs.length > 500) db.devState.adminActivityLogs.length = 500;
    db.persistDevStore();
    return entry;
  },
};

// ============================================================================
// 17. STORE SETTINGS REPOSITORY (`storeSettings`)
// ============================================================================
export const storeSettingsRepository = {
  async get(): Promise<StoreSettings> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await StoreSettingsModel.findOne({ _key: 'singleton' }).lean();
      if (doc && (doc as { data?: StoreSettings }).data) {
        return (doc as { data: StoreSettings }).data;
      }
      // Fallback to default schema structure if settings singleton hasn't been inserted yet
      return db.devState.settings;
    }
    return db.devState.settings;
  },

  async save(settings: StoreSettings): Promise<StoreSettings> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      await StoreSettingsModel.findOneAndUpdate(
        { _key: 'singleton' },
        { $set: { _key: 'singleton', data: settings } },
        { upsert: true, new: true },
      );
      return settings;
    }
    db.devState.settings = settings;
    db.persistDevStore();
    return settings;
  },
};

// ============================================================================
// 18. DEVICE TOKEN REPOSITORY (`deviceTokens`)
// ============================================================================
export const deviceTokenRepository = {
  async findRecent(limit = 40): Promise<MobileDeviceRegistration[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const docs = await DeviceTokenModel.find({ active: { $ne: false } })
        .sort({ updatedAt: -1 })
        .limit(limit)
        .lean();
      return docs.map((d) => stripMongoInternal<MobileDeviceRegistration>(d));
    }
    return (db.devState.mobileDevices || []).slice(0, limit);
  },

  async count(): Promise<number> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      return DeviceTokenModel.countDocuments({ active: { $ne: false } });
    }
    return (db.devState.mobileDevices || []).length;
  },

  async upsert(device: MobileDeviceRegistration): Promise<MobileDeviceRegistration> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const updated = await DeviceTokenModel.findOneAndUpdate(
        { pushToken: device.pushToken },
        {
          $set: {
            platform: device.platform,
            deviceName: device.deviceName,
            appVersion: device.appVersion,
            userId: device.userId,
            email: device.email,
            active: true,
          },
          $setOnInsert: { id: device.id, pushToken: device.pushToken },
        },
        { upsert: true, new: true },
      ).lean();
      return stripMongoInternal<MobileDeviceRegistration>(updated);
    }
    const list = db.devState.mobileDevices || (db.devState.mobileDevices = []);
    const existing = list.find((d) => d.pushToken === device.pushToken);
    if (existing) {
      Object.assign(existing, device, { id: existing.id, createdAt: existing.createdAt });
    } else {
      list.unshift(device);
      if (list.length > 2000) list.length = 2000;
    }
    db.persistDevStore();
    return device;
  },

  async deleteByPushToken(pushToken: string): Promise<boolean> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const res = await DeviceTokenModel.deleteOne({ pushToken });
      return res.deletedCount > 0;
    }
    const list = db.devState.mobileDevices || [];
    const before = list.length;
    db.devState.mobileDevices = list.filter((d) => d.pushToken !== pushToken);
    const removed = before !== db.devState.mobileDevices.length;
    if (removed) db.persistDevStore();
    return removed;
  },
};

// ============================================================================
// 19. SESSION REPOSITORY (`sessions`)
// ============================================================================
export interface PersistedSessionDoc {
  sid?: string;
  tokenHash: string;
  subjectId: string;
  email: string;
  kind: 'customer' | 'admin';
  role?: string;
  expiresAt: Date;
}

export const sessionRepository = {
  async upsert(doc: PersistedSessionDoc): Promise<void> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      await SessionModel.updateOne(
        { tokenHash: doc.tokenHash },
        { $set: doc },
        { upsert: true },
      );
    }
  },

  async findByTokenHash(tokenHash: string): Promise<PersistedSessionDoc | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await SessionModel.findOne({
        tokenHash,
        expiresAt: { $gt: new Date() },
      }).lean();
      return doc ? (stripMongoInternal<PersistedSessionDoc>(doc) as PersistedSessionDoc) : null;
    }
    return null;
  },

  async deleteByTokenHash(tokenHash: string): Promise<void> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      await SessionModel.deleteOne({ tokenHash });
    }
  },

  async deleteForSubject(subjectId: string, kind?: 'customer' | 'admin'): Promise<void> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const filter: Record<string, unknown> = { subjectId };
      if (kind) filter.kind = kind;
      await SessionModel.deleteMany(filter);
    }
  },
};

// ============================================================================
// 20. MOBILE API KEY REPOSITORY (`mobileApiKeys`)
// ============================================================================
export const mobileApiKeyRepository = {
  async findAll(): Promise<MobileAppClientKey[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const docs = await MobileApiKeyModel.find({}).sort({ createdAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal<MobileAppClientKey>(d));
    }
    return [...(db.devState.mobileApiKeys || [])];
  },

  async countActive(): Promise<number> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      return MobileApiKeyModel.countDocuments({ active: true });
    }
    return (db.devState.mobileApiKeys || []).filter((k) => k.active).length;
  },

  async create(record: MobileAppClientKey): Promise<MobileAppClientKey> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const created = await MobileApiKeyModel.create(record);
      return stripMongoInternal<MobileAppClientKey>(created.toObject());
    }
    const keys = db.devState.mobileApiKeys || (db.devState.mobileApiKeys = []);
    keys.unshift(record);
    db.persistDevStore();
    return record;
  },

  async touchLastUsed(id: string): Promise<void> {
    const now = new Date().toISOString();
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      await MobileApiKeyModel.updateOne({ id }, { $set: { lastUsedAt: now } });
      return;
    }
    const rec = (db.devState.mobileApiKeys || []).find((k) => k.id === id);
    if (rec) {
      rec.lastUsedAt = now;
      db.persistDevStore();
    }
  },

  async revokeById(id: string): Promise<MobileAppClientKey | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const updated = await MobileApiKeyModel.findOneAndUpdate(
        { id },
        { $set: { active: false } },
        { new: true },
      ).lean();
      return updated ? stripMongoInternal<MobileAppClientKey>(updated) : null;
    }
    const key = (db.devState.mobileApiKeys || []).find((k) => k.id === id);
    if (!key) return null;
    key.active = false;
    db.persistDevStore();
    return key;
  },
};

// ============================================================================
// OPERATIONAL SUPPORT REPOSITORIES (Analytics, Newsletter, LoginHistory, Meta)
// ============================================================================
export const analyticsRepository = {
  async recordTraffic(event: TrafficEvent): Promise<void> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      await TrafficEventModel.create(event);
      return;
    }
    db.devState.trafficEvents.push(event);
    if (db.devState.trafficEvents.length > 10_000) {
      db.devState.trafficEvents.splice(0, db.devState.trafficEvents.length - 10_000);
    }
    db.persistDevStore();
  },

  async recordEvent(event: AnalyticsEvent): Promise<void> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      await AnalyticsEventModel.create(event);
      return;
    }
    db.devState.analyticsEvents.push(event);
    if (db.devState.analyticsEvents.length > 20_000) {
      db.devState.analyticsEvents.splice(0, db.devState.analyticsEvents.length - 20_000);
    }
    db.persistDevStore();
  },

  async recordManyEvents(events: AnalyticsEvent[]): Promise<void> {
    if (!events.length) return;
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      await AnalyticsEventModel.insertMany(events, { ordered: false });
      return;
    }
    db.devState.analyticsEvents.push(...events);
    if (db.devState.analyticsEvents.length > 20_000) {
      db.devState.analyticsEvents.splice(0, db.devState.analyticsEvents.length - 20_000);
    }
    db.persistDevStore();
  },

  async findTrafficEvents(fromIso?: string, toIso?: string): Promise<TrafficEvent[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const filter: Record<string, unknown> = {};
      if (fromIso || toIso) {
        filter.timestamp = {
          ...(fromIso ? { $gte: fromIso } : {}),
          ...(toIso ? { $lte: toIso } : {}),
        };
      }
      const docs = await TrafficEventModel.find(filter).sort({ timestamp: -1 }).limit(10_000).lean();
      return docs.map((d) => stripMongoInternal<TrafficEvent>(d));
    }
    return db.devState.trafficEvents.filter((t) => {
      if (fromIso && t.timestamp < fromIso) return false;
      if (toIso && t.timestamp > toIso) return false;
      return true;
    });
  },

  async findAnalyticsEvents(fromIso?: string, toIso?: string): Promise<AnalyticsEvent[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const filter: Record<string, unknown> = {};
      if (fromIso || toIso) {
        filter.timestamp = {
          ...(fromIso ? { $gte: fromIso } : {}),
          ...(toIso ? { $lte: toIso } : {}),
        };
      }
      const docs = await AnalyticsEventModel.find(filter).sort({ timestamp: -1 }).limit(20_000).lean();
      return docs.map((d) => stripMongoInternal<AnalyticsEvent>(d));
    }
    return db.devState.analyticsEvents.filter((e) => {
      if (fromIso && e.timestamp < fromIso) return false;
      if (toIso && e.timestamp > toIso) return false;
      return true;
    });
  },
};

export const newsletterRepository = {
  async findAll(): Promise<NewsletterSubscriber[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const docs = await NewsletterSubscriberModel.find({}).sort({ subscribedAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal<NewsletterSubscriber>(d));
    }
    return [...db.devState.newsletterSubscribers];
  },

  async subscribeIfNew(sub: NewsletterSubscriber): Promise<boolean> {
    const email = sub.email.trim().toLowerCase();
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const res = await NewsletterSubscriberModel.updateOne(
        { email },
        { $setOnInsert: { ...sub, email } },
        { upsert: true },
      );
      return res.upsertedCount > 0;
    }
    if (db.devState.newsletterSubscribers.some((s) => s.email.toLowerCase() === email)) {
      return false;
    }
    db.devState.newsletterSubscribers.unshift({ ...sub, email });
    db.persistDevStore();
    return true;
  },
};

export const loginHistoryRepository = {
  async findRecent(limit = 40): Promise<LoginHistoryEntry[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const docs = await LoginHistoryModel.find({}).sort({ timestamp: -1 }).limit(limit).lean();
      return docs.map((d) => stripMongoInternal<LoginHistoryEntry>(d));
    }
    return db.devState.loginHistory.slice(0, limit);
  },

  async record(entry: LoginHistoryEntry): Promise<void> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      await LoginHistoryModel.create(entry);
      return;
    }
    db.devState.loginHistory.unshift(entry);
    if (db.devState.loginHistory.length > 500) db.devState.loginHistory.length = 500;
    db.persistDevStore();
  },
};

export const systemMetaRepository = {
  async get(): Promise<{ adminClaimed: boolean; seededAt: string }> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await SystemMetaModel.findOne({ _key: 'singleton' }).lean();
      if (doc) {
        const d = doc as { adminClaimed?: boolean; seededAt?: string };
        return {
          adminClaimed: Boolean(d.adminClaimed),
          seededAt: d.seededAt || new Date().toISOString(),
        };
      }
      return { adminClaimed: false, seededAt: new Date().toISOString() };
    }
    return db.devState.meta;
  },

  async setAdminClaimed(claimed: boolean): Promise<void> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      await SystemMetaModel.updateOne(
        { _key: 'singleton' },
        { $set: { _key: 'singleton', adminClaimed: claimed } },
        { upsert: true },
      );
      return;
    }
    db.devState.meta.adminClaimed = claimed;
    db.persistDevStore();
  },
};

// ============================================================================
// 21. POPUP CAMPAIGN REPOSITORY (`popups`)
// ============================================================================
export const popupRepository = {
  async findAll(): Promise<PopupCampaign[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const docs = await PopupCampaignModel.find({}).sort({ updatedAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal<PopupCampaign>(d));
    }
    return [...(db.devState.popups || [])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },

  async findById(id: string): Promise<PopupCampaign | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await PopupCampaignModel.findOne({ id }).lean();
      return doc ? stripMongoInternal<PopupCampaign>(doc) : null;
    }
    return (db.devState.popups || []).find((p) => p.id === id) || null;
  },

  async create(popup: PopupCampaign): Promise<PopupCampaign> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const created = await PopupCampaignModel.create(popup);
      return stripMongoInternal<PopupCampaign>(created.toObject());
    }
    const list = db.devState.popups || (db.devState.popups = []);
    list.unshift(popup);
    db.persistDevStore();
    return popup;
  },

  async updateById(id: string, patch: Partial<PopupCampaign>): Promise<PopupCampaign | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const updated = await PopupCampaignModel.findOneAndUpdate(
        { id },
        { $set: patch },
        { new: true },
      ).lean();
      return updated ? stripMongoInternal<PopupCampaign>(updated) : null;
    }
    const list = db.devState.popups || (db.devState.popups = []);
    const target = list.find((p) => p.id === id);
    if (!target) return null;
    Object.assign(target, patch);
    db.persistDevStore();
    return target;
  },

  async deleteById(id: string): Promise<boolean> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const res = await PopupCampaignModel.deleteOne({ id });
      return res.deletedCount > 0;
    }
    const list = db.devState.popups || [];
    const before = list.length;
    db.devState.popups = list.filter((p) => p.id !== id);
    const removed = before !== db.devState.popups.length;
    if (removed) db.persistDevStore();
    return removed;
  },
};

// ============================================================================
// 22. PASSWORD RESET TOKEN REPOSITORY (`passwordResetTokens` TTL)
// ============================================================================
export const passwordResetRepository = {
  async create(record: PasswordResetTokenRecord): Promise<PasswordResetTokenRecord> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      await PasswordResetTokenModel.deleteMany({ userId: record.userId });
      await PasswordResetTokenModel.create({
        id: record.id,
        userId: record.userId,
        email: record.email.toLowerCase(),
        tokenHash: record.tokenHash,
        expiresAt: new Date(record.expiresAt),
      });
      return record;
    }
    const list = db.devState.passwordResetTokens || (db.devState.passwordResetTokens = []);
    db.devState.passwordResetTokens = list.filter((t) => t.userId !== record.userId);
    db.devState.passwordResetTokens.unshift(record);
    db.persistDevStore();
    return record;
  },

  async findByTokenHash(tokenHash: string): Promise<PasswordResetTokenRecord | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await PasswordResetTokenModel.findOne({
        tokenHash,
        expiresAt: { $gt: new Date() },
      }).lean();
      if (!doc) return null;
      const d = doc as unknown as {
        id: string;
        userId: string;
        email: string;
        tokenHash: string;
        expiresAt: Date | string;
        createdAt?: Date | string;
      };
      return {
        id: d.id,
        userId: d.userId,
        email: d.email,
        tokenHash: d.tokenHash,
        expiresAt: d.expiresAt instanceof Date ? d.expiresAt.toISOString() : String(d.expiresAt),
        createdAt: d.createdAt instanceof Date ? d.createdAt.toISOString() : String(d.createdAt || ''),
      };
    }
    const now = Date.now();
    const list = db.devState.passwordResetTokens || [];
    const found = list.find((t) => t.tokenHash === tokenHash && new Date(t.expiresAt).getTime() > now);
    return found || null;
  },

  async deleteById(id: string): Promise<void> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      await PasswordResetTokenModel.deleteOne({ id });
      return;
    }
    db.devState.passwordResetTokens = (db.devState.passwordResetTokens || []).filter((t) => t.id !== id);
    db.persistDevStore();
  },
};

// ============================================================================
// 23. MEDIA ASSET REPOSITORY (`mediaAssets` — Cloudinary / Local Upload Registry)
// ============================================================================
export const mediaRepository = {
  async findAll(limit = 100): Promise<MediaAssetRecord[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const docs = await MediaAssetModel.find({}).sort({ createdAt: -1 }).limit(limit).lean();
      return docs.map((d) => stripMongoInternal<MediaAssetRecord>(d));
    }
    return (db.devState.mediaAssets || []).slice(0, limit);
  },

  async findById(id: string): Promise<MediaAssetRecord | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await MediaAssetModel.findOne({ id }).lean();
      return doc ? stripMongoInternal<MediaAssetRecord>(doc) : null;
    }
    return (db.devState.mediaAssets || []).find((m) => m.id === id) || null;
  },

  async create(asset: MediaAssetRecord): Promise<MediaAssetRecord> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const created = await MediaAssetModel.create(asset);
      return stripMongoInternal<MediaAssetRecord>(created.toObject());
    }
    const list = db.devState.mediaAssets || (db.devState.mediaAssets = []);
    list.unshift(asset);
    if (list.length > 500) list.length = 500;
    db.persistDevStore();
    return asset;
  },

  async deleteById(id: string): Promise<MediaAssetRecord | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const deleted = await MediaAssetModel.findOneAndDelete({ id }).lean();
      return deleted ? stripMongoInternal<MediaAssetRecord>(deleted) : null;
    }
    const list = db.devState.mediaAssets || [];
    const target = list.find((m) => m.id === id) || null;
    if (target) {
      db.devState.mediaAssets = list.filter((m) => m.id !== id);
      db.persistDevStore();
    }
    return target;
  },
};

