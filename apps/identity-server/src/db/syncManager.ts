import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { prisma } from '../config/database.js';
import { logger } from '../utils/logger.js';
import { getMongoCollection, markPostgresHealth, mongoEq, sanitizeMongoDoc } from './mongo.js';

export interface PersistentSyncItem {
  id: string;
  collection: string;
  recordKey: string;
  operation: 'upsert' | 'delete';
  payload?: Record<string, unknown> | null;
  version: number;
  status: 'PENDING' | 'SYNCED' | 'CONFLICT';
  errorMessage?: string | null;
  createdAt: Date;
  updatedAt: Date;
  syncedAt?: Date | null;
}

const FALLBACK_QUEUE_FILE = path.resolve(process.cwd(), '.sync-queue.fallback.json');

let lastSyncAt: string | null = null;
let hydratedFromMongo = false;
let replayInFlight: Promise<{ replayed: number; failed: number; remaining: number }> | null = null;

export function getLastSyncAt(): string | null {
  return lastSyncAt;
}

export function setLastSyncAt(iso: string | null) {
  lastSyncAt = iso;
}

function normalizeDates(obj: Record<string, any>): Record<string, any> {
  const dateFields = new Set([
    'createdAt',
    'updatedAt',
    'expiresAt',
    'lastActiveAt',
    'revokedAt',
    'usedAt',
    'emailVerifiedAt',
    'totpVerifiedAt',
    'lastLoginAt',
    'timestamp',
    'acceptedAt',
    'lastUsedAt',
    'rotatedAt',
    'verifiedAt',
    'syncedAt',
  ]);

  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === '_id') continue;
    if (v === null || v === undefined) {
      out[k] = v;
    } else if (dateFields.has(k) && typeof v === 'string') {
      out[k] = new Date(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function saveFallbackFile(items: PersistentSyncItem[]) {
  try {
    if (items.length === 0) {
      if (fs.existsSync(FALLBACK_QUEUE_FILE)) fs.unlinkSync(FALLBACK_QUEUE_FILE);
      return;
    }
    fs.writeFileSync(FALLBACK_QUEUE_FILE, JSON.stringify(items), 'utf8');
  } catch {
    // Non-fatal fallback file write
  }
}

function loadFallbackFile(): PersistentSyncItem[] {
  try {
    if (!fs.existsSync(FALLBACK_QUEUE_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(FALLBACK_QUEUE_FILE, 'utf8')) as PersistentSyncItem[];
    return Array.isArray(parsed)
      ? parsed.map((i) => ({
          ...i,
          createdAt: new Date(i.createdAt),
          updatedAt: new Date(i.updatedAt),
        }))
      : [];
  } catch {
    return [];
  }
}

export async function persistSyncQueueItem(item: PersistentSyncItem): Promise<void> {
  try {
    const col = await getMongoCollection<PersistentSyncItem>('database_sync_queue');
    if (col) {
      await col.updateOne(
        {
          collection: mongoEq(item.collection),
          recordKey: mongoEq(item.recordKey),
          status: 'PENDING',
        },
        {
          $set: sanitizeMongoDoc({
            operation: item.operation,
            payload: item.payload ?? null,
            version: item.version,
            status: 'PENDING',
            errorMessage: null,
            updatedAt: item.updatedAt,
          }),
          $setOnInsert: sanitizeMongoDoc({
            id: item.id,
            collection: item.collection,
            recordKey: item.recordKey,
            createdAt: item.createdAt,
            syncedAt: null,
          }),
        },
        { upsert: true }
      );
      return;
    }
  } catch (err) {
    logger.warn('Mongo sync queue write failed; writing local fallback', {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  const cur = loadFallbackFile().filter(
    (x) => !(x.collection === item.collection && x.recordKey === item.recordKey && x.status === 'PENDING')
  );
  cur.push(item);
  saveFallbackFile(cur);
}

export async function loadPendingSyncItemsFromDurableStore(): Promise<PersistentSyncItem[]> {
  const results: PersistentSyncItem[] = [...loadFallbackFile().filter((i) => i.status === 'PENDING')];
  try {
    const col = await getMongoCollection<PersistentSyncItem>('database_sync_queue');
    if (col) {
      const mongoPending = await col
        .find({ status: 'PENDING' })
        .sort({ createdAt: 1 })
        .toArray();
      const seen = new Set(results.map((r) => `${r.collection}:${r.recordKey}`));
      for (const doc of mongoPending) {
        const key = `${doc.collection}:${doc.recordKey}`;
        if (!seen.has(key)) {
          results.push({
            id: doc.id,
            collection: doc.collection,
            recordKey: doc.recordKey,
            operation: doc.operation,
            payload: doc.payload ?? null,
            version: doc.version ?? 1,
            status: doc.status,
            errorMessage: doc.errorMessage ?? null,
            createdAt: new Date(doc.createdAt),
            updatedAt: new Date(doc.updatedAt),
            syncedAt: doc.syncedAt ? new Date(doc.syncedAt) : null,
          });
        }
      }
    }
  } catch {
    // Mongo unreachable right now; return fallback items
  }
  hydratedFromMongo = true;
  return results;
}

export function isQueueHydrated(): boolean {
  return hydratedFromMongo;
}

export function resetQueueHydrationFlag(): void {
  hydratedFromMongo = false;
}

async function resolveLatestMongoEntity(
  collection: string,
  recordKey: string,
  raw: Record<string, any> | null,
  itemVersion: number
): Promise<Record<string, any> | null> {
  try {
    const col = await getMongoCollection(collection);
    if (!col) return raw;
    const mongoDoc = await col.findOne({ id: mongoEq(recordKey) });
    if (!mongoDoc) return raw;
    const { _id, ...clean } = mongoDoc as Record<string, any>;
    const normalizedMongo = normalizeDates(clean);
    const mongoVersion = typeof normalizedMongo.version === 'number' ? normalizedMongo.version : 1;
    if (!raw || mongoVersion >= itemVersion) {
      return normalizedMongo;
    }
    return raw;
  } catch {
    return raw;
  }
}

async function applySyncItemToPostgres(item: PersistentSyncItem): Promise<void> {
  const raw = item.payload ? normalizeDates(item.payload) : null;

  switch (item.collection) {
    case 'superadmin_users': {
      if (item.operation === 'delete') {
        await prisma.superAdminUser.deleteMany({ where: { id: item.recordKey } });
        return;
      }
      const latestRaw = await resolveLatestMongoEntity('superadmin_users', item.recordKey, raw, item.version ?? 1);
      if (!latestRaw) return;
      const sanitized = { ...latestRaw };
      if (sanitized.createdById) {
        const creator = await prisma.superAdminUser.findUnique({
          where: { id: sanitized.createdById },
          select: { id: true },
        });
        if (!creator) {
          const saCol = await getMongoCollection('superadmin_users');
          const creatorInMongo = saCol && typeof sanitized.createdById === 'string'
            ? await saCol.findOne({ id: mongoEq(sanitized.createdById) }, { projection: { id: 1 } })
            : null;
          if (!creatorInMongo) {
            sanitized.createdById = null;
          }
        }
      }
      const existing = await prisma.superAdminUser.findUnique({ where: { id: item.recordKey } });
      const effectiveVersion = typeof sanitized.version === 'number' ? sanitized.version : (item.version ?? 1);
      if (existing) {
        if ((existing.version ?? 1) > effectiveVersion && existing.updatedAt > (sanitized.updatedAt ?? new Date(0))) {
          return;
        }
        await prisma.superAdminUser.update({ where: { id: item.recordKey }, data: sanitized });
      } else {
        await prisma.superAdminUser.upsert({
          where: { email: sanitized.email },
          create: sanitized as any,
          update: sanitized as any,
        });
      }
      return;
    }

    case 'superadmin_sessions': {
      if (!raw) return;
      if (item.recordKey.startsWith('tokenHash:')) {
        const th = item.recordKey.slice('tokenHash:'.length);
        await prisma.superAdminSession.updateMany({
          where: { tokenHash: th, revokedAt: null },
          data: { revokedAt: raw.revokedAt || new Date() },
        });
        return;
      }
      const existing = await prisma.superAdminSession.findUnique({ where: { id: item.recordKey } });
      if (existing) {
        const patch = { ...raw };
        if (existing.revokedAt && !patch.revokedAt) {
          patch.revokedAt = existing.revokedAt;
        }
        await prisma.superAdminSession.update({ where: { id: item.recordKey }, data: patch });
      } else if (item.recordKey.startsWith('superAdmin:')) {
        const saId = item.recordKey.slice('superAdmin:'.length);
        await prisma.superAdminSession.updateMany({
          where: { superAdminId: saId, revokedAt: null },
          data: { revokedAt: raw.revokedAt || new Date() },
        });
      } else {
        const full = raw.tokenHash
          ? raw
          : await resolveFullDocForCreate('superadmin_sessions', item.recordKey, raw);
        if (!full || !full.tokenHash) return;
        await prisma.superAdminSession.create({ data: full as any });
      }
      return;
    }

    case 'users': {
      if (item.operation === 'delete') {
        await prisma.user.deleteMany({ where: { id: item.recordKey } });
        return;
      }
      const latestRaw = await resolveLatestMongoEntity('users', item.recordKey, raw, item.version ?? 1);
      if (!latestRaw) return;
      const existing = await prisma.user.findUnique({ where: { id: item.recordKey } });
      const effectiveVersion = typeof latestRaw.version === 'number' ? latestRaw.version : (item.version ?? 1);
      if (existing) {
        // Tombstone & version check: keep suspended status if already suspended locally with newer version
        if ((existing.version ?? 1) > effectiveVersion && existing.updatedAt > (latestRaw.updatedAt ?? new Date(0))) {
          return;
        }
        await prisma.user.update({ where: { id: item.recordKey }, data: latestRaw });
      } else {
        await prisma.user.upsert({
          where: { email: latestRaw.email },
          create: latestRaw as any,
          update: latestRaw as any,
        });
      }
      return;
    }

    case 'sessions': {
      if (!raw) return;
      if (item.recordKey.startsWith('tokenHash:')) {
        const th = item.recordKey.slice('tokenHash:'.length);
        await prisma.session.updateMany({
          where: { tokenHash: th, revokedAt: null },
          data: { revokedAt: raw.revokedAt || new Date() },
        });
        return;
      }
      const existing = await prisma.session.findUnique({ where: { id: item.recordKey } });
      if (existing) {
        const patch = { ...raw };
        if (existing.revokedAt && !patch.revokedAt) {
          patch.revokedAt = existing.revokedAt;
        }
        await prisma.session.update({ where: { id: item.recordKey }, data: patch });
      } else if (item.recordKey.startsWith('user:')) {
        const uid = item.recordKey.slice(5);
        await prisma.session.updateMany({
          where: { userId: uid, revokedAt: null },
          data: { revokedAt: raw.revokedAt || new Date() },
        });
      } else {
        const full = raw.tokenHash ? raw : await resolveFullDocForCreate('sessions', item.recordKey, raw);
        if (!full || !full.tokenHash) return;
        await prisma.session.create({ data: full as any });
      }
      return;
    }

    case 'organizations': {
      if (!raw) return;
      await prisma.organization.upsert({
        where: { id: raw.id },
        create: raw as any,
        update: raw as any,
      });
      return;
    }

    case 'memberships': {
      if (!raw) return;
      if (item.operation === 'delete') {
        await prisma.membership.deleteMany({ where: { id: item.recordKey } });
        return;
      }
      await prisma.membership.upsert({
        where: {
          userId_organizationId: {
            userId: raw.userId,
            organizationId: raw.organizationId,
          },
        },
        create: raw as any,
        update: raw as any,
      });
      return;
    }

    case 'oauth_clients': {
      if (!raw) return;
      await prisma.oAuthClient.upsert({
        where: { clientId: raw.clientId },
        create: raw as any,
        update: raw as any,
      });
      return;
    }

    case 'app_service_users': {
      if (item.operation === 'delete') {
        await prisma.appServiceUser.deleteMany({ where: { id: item.recordKey } });
        return;
      }
      const latestRaw = await resolveLatestMongoEntity(
        'app_service_users',
        item.recordKey,
        raw,
        item.version ?? 1
      );
      if (!latestRaw) return;
      const existing = await prisma.appServiceUser.findUnique({ where: { id: item.recordKey } });
      const effectiveVersion =
        typeof latestRaw.version === 'number' ? latestRaw.version : (item.version ?? 1);
      if (existing) {
        if (
          (existing.version ?? 1) > effectiveVersion &&
          existing.updatedAt > (latestRaw.updatedAt ?? new Date(0))
        ) {
          return;
        }
        await prisma.appServiceUser.update({ where: { id: item.recordKey }, data: latestRaw });
      } else {
        await prisma.appServiceUser.upsert({
          where: {
            applicationId_email: {
              applicationId: latestRaw.applicationId,
              email: latestRaw.email,
            },
          },
          create: latestRaw as any,
          update: latestRaw as any,
        });
      }
      return;
    }

    case 'app_service_sessions': {
      if (!raw) return;
      if (item.recordKey.startsWith('tokenHash:')) {
        const th = item.recordKey.slice('tokenHash:'.length);
        await prisma.appServiceSession.updateMany({
          where: { tokenHash: th, revokedAt: null },
          data: { revokedAt: raw.revokedAt || new Date() },
        });
        return;
      }
      if (item.recordKey.startsWith('appUser:')) {
        const auid = item.recordKey.slice('appUser:'.length);
        await prisma.appServiceSession.updateMany({
          where: { appUserId: auid, revokedAt: null },
          data: { revokedAt: raw.revokedAt || new Date() },
        });
        return;
      }
      const existing = await prisma.appServiceSession.findUnique({ where: { id: item.recordKey } });
      if (existing) {
        const patch = { ...raw };
        if (existing.revokedAt && !patch.revokedAt) {
          patch.revokedAt = existing.revokedAt;
        }
        await prisma.appServiceSession.update({ where: { id: item.recordKey }, data: patch });
      } else {
        const full = raw.tokenHash
          ? raw
          : await resolveFullDocForCreate('app_service_sessions', item.recordKey, raw);
        if (!full || !full.tokenHash) return;
        await prisma.appServiceSession.create({ data: full as any });
      }
      return;
    }

    case 'app_service_password_reset_tokens': {
      if (!raw) return;
      const existing = await prisma.appServicePasswordResetToken.findUnique({
        where: { id: item.recordKey },
      });
      if (existing) {
        await prisma.appServicePasswordResetToken.update({
          where: { id: item.recordKey },
          data: { usedAt: existing.usedAt || raw.usedAt || null },
        });
      } else {
        const full = raw.tokenHash
          ? raw
          : await resolveFullDocForCreate('app_service_password_reset_tokens', item.recordKey, raw);
        if (!full || !full.tokenHash) return;
        await prisma.appServicePasswordResetToken.create({ data: full as any });
      }
      return;
    }

    case 'oauth_consents': {
      if (item.operation === 'delete') {
        const parts = item.recordKey.split(':');
        if (parts.length === 3 && parts[0] === 'app') {
          const [, appUserId, clientId] = parts;
          await prisma.$transaction([
            prisma.oAuthRefreshToken.updateMany({
              where: { appUserId, clientId, revokedAt: null },
              data: { revokedAt: new Date() },
            }),
            prisma.oAuthConsent.deleteMany({ where: { appUserId, clientId } }),
          ]);
        } else {
          const [userId, clientId] = parts;
          if (userId && clientId) {
            await prisma.$transaction([
              prisma.oAuthRefreshToken.updateMany({
                where: { userId, clientId, revokedAt: null },
                data: { revokedAt: new Date() },
              }),
              prisma.oAuthConsent.deleteMany({ where: { userId, clientId } }),
            ]);
          }
        }
        return;
      }
      if (!raw) return;
      if (raw.appUserId) {
        await prisma.oAuthConsent.upsert({
          where: { appUserId_clientId: { appUserId: raw.appUserId, clientId: raw.clientId } },
          create: raw as any,
          update: raw as any,
        });
      } else if (raw.userId) {
        await prisma.oAuthConsent.upsert({
          where: { userId_clientId: { userId: raw.userId, clientId: raw.clientId } },
          create: raw as any,
          update: raw as any,
        });
      }
      return;
    }

    case 'oauth_authorization_codes': {
      if (!raw) return;
      const existing = await prisma.oAuthAuthorizationCode.findUnique({ where: { id: item.recordKey } });
      if (existing) {
        // Replay prevention: preserve usedAt if marked used in either database
        const usedAt = existing.usedAt || raw.usedAt || null;
        await prisma.oAuthAuthorizationCode.update({
          where: { id: item.recordKey },
          data: { usedAt },
        });
      } else {
        const full = raw.codeHash ? raw : await resolveFullDocForCreate('oauth_authorization_codes', item.recordKey, raw);
        if (!full || !full.codeHash) return;
        await prisma.oAuthAuthorizationCode.create({ data: full as any });
      }
      return;
    }

    case 'oauth_refresh_tokens': {
      if (!raw) return;
      const existing = await prisma.oAuthRefreshToken.findUnique({
        where: { tokenHash: raw.tokenHash || item.recordKey },
      });
      if (existing) {
        await prisma.oAuthRefreshToken.update({
          where: { id: existing.id },
          data: {
            revokedAt: existing.revokedAt || raw.revokedAt || null,
            replacedByTokenHash: existing.replacedByTokenHash || raw.replacedByTokenHash || null,
          },
        });
      } else {
        await prisma.oAuthRefreshToken.create({ data: raw as any });
      }
      return;
    }

    case 'email_verification_tokens': {
      if (!raw) return;
      const existing = await prisma.emailVerificationToken.findUnique({ where: { id: item.recordKey } });
      if (existing) {
        await prisma.emailVerificationToken.update({
          where: { id: item.recordKey },
          data: { usedAt: existing.usedAt || raw.usedAt || null },
        });
      } else {
        const full = raw.tokenHash
          ? raw
          : await resolveFullDocForCreate('email_verification_tokens', item.recordKey, raw);
        if (!full || !full.tokenHash) return;
        await prisma.emailVerificationToken.create({ data: full as any });
      }
      return;
    }

    case 'login_otps': {
      if (!raw) return;
      const existing = await prisma.loginOtp.findUnique({ where: { id: item.recordKey } });
      if (existing) {
        await prisma.loginOtp.update({
          where: { id: item.recordKey },
          data: {
            usedAt: existing.usedAt || raw.usedAt || null,
            attempts: Math.max(existing.attempts ?? 0, raw.attempts ?? 0),
          },
        });
      } else {
        const full = raw.email ? raw : await resolveFullDocForCreate('login_otps', item.recordKey, raw);
        if (!full || !full.email) return;
        await prisma.loginOtp.create({ data: full as any });
      }
      return;
    }

    case 'password_reset_tokens': {
      if (!raw) return;
      const existing = await prisma.passwordResetToken.findUnique({ where: { id: item.recordKey } });
      if (existing) {
        await prisma.passwordResetToken.update({
          where: { id: item.recordKey },
          data: { usedAt: existing.usedAt || raw.usedAt || null },
        });
      } else {
        const full = raw.tokenHash
          ? raw
          : await resolveFullDocForCreate('password_reset_tokens', item.recordKey, raw);
        if (!full || !full.tokenHash) return;
        await prisma.passwordResetToken.create({ data: full as any });
      }
      return;
    }

    case 'superadmin_password_reset_tokens': {
      if (!raw) return;
      const existing = await prisma.superAdminPasswordResetToken.findUnique({
        where: { id: item.recordKey },
      });
      if (existing) {
        await prisma.superAdminPasswordResetToken.update({
          where: { id: item.recordKey },
          data: { usedAt: existing.usedAt || raw.usedAt || null },
        });
      } else {
        const full = raw.tokenHash
          ? raw
          : await resolveFullDocForCreate('superadmin_password_reset_tokens', item.recordKey, raw);
        if (!full || !full.tokenHash) return;
        await prisma.superAdminPasswordResetToken.create({ data: full as any });
      }
      return;
    }

    case 'applications': {
      if (!raw) return;
      if (item.operation === 'delete') {
        await prisma.application.deleteMany({ where: { id: item.recordKey } });
        return;
      }
      await prisma.application.upsert({ where: { id: raw.id }, create: raw as any, update: raw as any });
      return;
    }

    case 'application_environments': {
      if (!raw) return;
      await prisma.applicationEnvironment.upsert({ where: { id: raw.id }, create: raw as any, update: raw as any });
      return;
    }

    case 'application_authentication_configs': {
      if (!raw) return;
      await prisma.applicationAuthenticationConfig.upsert({
        where: { applicationId: raw.applicationId },
        create: raw as any,
        update: raw as any,
      });
      return;
    }

    case 'application_brandings': {
      if (!raw) return;
      await prisma.applicationBranding.upsert({ where: { id: raw.id }, create: raw as any, update: raw as any });
      return;
    }

    case 'application_sso_connections': {
      if (!raw) return;
      await prisma.applicationSsoConnection.upsert({
        where: {
          applicationId_provider: {
            applicationId: raw.applicationId,
            provider: raw.provider,
          },
        },
        create: raw as any,
        update: raw as any,
      });
      return;
    }

    case 'application_waitlist_entries': {
      if (item.operation === 'delete') {
        await prisma.applicationWaitlistEntry.deleteMany({ where: { id: item.recordKey } });
        return;
      }
      if (!raw) return;
      await prisma.applicationWaitlistEntry.upsert({
        where: {
          applicationId_email: {
            applicationId: raw.applicationId,
            email: raw.email,
          },
        },
        create: raw as any,
        update: raw as any,
      });
      return;
    }

    case 'services': {
      if (!raw) return;
      await prisma.service.upsert({ where: { id: raw.id }, create: raw as any, update: raw as any });
      return;
    }

    case 'service_accesses': {
      if (!raw) return;
      if (raw.appUserId) {
        const existing = await prisma.serviceAccess.findUnique({
          where: { serviceId_appUserId: { serviceId: raw.serviceId, appUserId: raw.appUserId } },
        });
        if (existing && existing.version > (item.version ?? 1)) {
          return;
        }
        await prisma.serviceAccess.upsert({
          where: { serviceId_appUserId: { serviceId: raw.serviceId, appUserId: raw.appUserId } },
          create: raw as any,
          update: raw as any,
        });
        return;
      }
      if (!raw.userId) return;
      const existing = await prisma.serviceAccess.findUnique({
        where: { serviceId_userId: { serviceId: raw.serviceId, userId: raw.userId } },
      });
      if (existing && existing.version > (item.version ?? 1)) {
        return;
      }
      await prisma.serviceAccess.upsert({
        where: { serviceId_userId: { serviceId: raw.serviceId, userId: raw.userId } },
        create: raw as any,
        update: raw as any,
      });
      return;
    }

    case 'application_credentials': {
      if (!raw) return;
      await prisma.applicationCredential.upsert({ where: { id: raw.id }, create: raw as any, update: raw as any });
      return;
    }

    case 'application_sessions': {
      if (!raw) return;
      const existing = await prisma.applicationSession.findUnique({ where: { id: item.recordKey } });
      if (existing) {
        await prisma.applicationSession.update({
          where: { id: item.recordKey },
          data: {
            revokedAt: existing.revokedAt || raw.revokedAt || null,
            lastActiveAt: raw.lastActiveAt || existing.lastActiveAt,
          },
        });
      } else {
        await prisma.applicationSession.create({ data: raw as any });
      }
      return;
    }

    case 'mfa_enrollments': {
      if (!raw) return;
      await prisma.mfaEnrollment.upsert({
        where: { userId: raw.userId },
        create: raw as any,
        update: raw as any,
      });
      return;
    }

    case 'organization_invitations': {
      if (!raw) return;
      await prisma.organizationInvitation.upsert({
        where: { id: raw.id },
        create: raw as any,
        update: raw as any,
      });
      return;
    }
  }
}

/**
 * Replays pending MongoDB failover mutations onto PostgreSQL deterministically once Postgres recovers.
 */
const REPLAY_PRIORITY: Record<string, number> = {
  users: 1,
  superadmin_users: 1,
  organizations: 2,
  applications: 3,
  application_environments: 4,
  application_authentication_configs: 5,
  application_brandings: 6,
  application_sso_connections: 6,
  application_waitlist_entries: 6,
  memberships: 7,
  oauth_clients: 8,
  services: 9,
  app_service_users: 9,
  service_accesses: 10,
  application_credentials: 11,
  mfa_enrollments: 12,
  organization_invitations: 13,
  sessions: 14,
  app_service_sessions: 14,
  superadmin_sessions: 14,
  application_sessions: 15,
  oauth_consents: 16,
  oauth_authorization_codes: 17,
  oauth_refresh_tokens: 18,
  login_otps: 19,
  password_reset_tokens: 20,
  superadmin_password_reset_tokens: 20,
  app_service_password_reset_tokens: 20,
  email_verification_tokens: 21,
};

function isConflictReplayError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const anyErr = err as { code?: string; name?: string };
  return (
    anyErr.code === 'P2003' ||
    anyErr.code === 'P2025' ||
    anyErr.name === 'PrismaClientValidationError'
  );
}

async function resolveFullDocForCreate(
  collection: string,
  recordKey: string,
  raw: Record<string, any>
): Promise<Record<string, any> | null> {
  const col = await getMongoCollection(collection);
  if (!col) return null;
  const mongoDoc = await col.findOne({ id: mongoEq(recordKey) });
  if (!mongoDoc) return null;
  const { _id, ...clean } = mongoDoc as Record<string, any>;
  return normalizeDates({ ...clean, ...raw });
}

export async function replayPersistentQueue(
  onItemSynced?: (
    collection: string,
    recordKey: string,
    version: number,
    outcome: 'synced' | 'conflict'
  ) => void
): Promise<{ replayed: number; failed: number; remaining: number }> {
  if (replayInFlight) return replayInFlight;

  replayInFlight = (async () => {
    const start = Date.now();
    try {
      await Promise.race([
        prisma.$queryRaw`SELECT 1`,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Postgres unreachable during sync replay')), 3000)
        ),
      ]);
      markPostgresHealth(true, Date.now() - start);
    } catch {
      const pending = await loadPendingSyncItemsFromDurableStore();
      return { replayed: 0, failed: 0, remaining: pending.length };
    }

    const rawItems = await loadPendingSyncItemsFromDurableStore();
    if (rawItems.length === 0) {
      return { replayed: 0, failed: 0, remaining: 0 };
    }

    const items = [...rawItems].sort((a, b) => {
      const pa = REPLAY_PRIORITY[a.collection] ?? 99;
      const pb = REPLAY_PRIORITY[b.collection] ?? 99;
      if (pa !== pb) return pa - pb;
      return a.createdAt.getTime() - b.createdAt.getTime();
    });

    let replayed = 0;
    let failed = 0;
    const mongoQueueCol = await getMongoCollection<PersistentSyncItem>('database_sync_queue');
    const fallbackItems = loadFallbackFile();
    const resolvedFallbackKeys = new Set<string>();

    for (const item of items) {
      try {
        await applySyncItemToPostgres(item);
        const now = new Date();
        if (mongoQueueCol) {
          await mongoQueueCol.updateOne(
            { id: mongoEq(item.id) },
            { $set: { status: 'SYNCED', syncedAt: now, updatedAt: now, errorMessage: null } }
          );
        }
        // Mirror queue sync receipt to Postgres asynchronously so replay loop stays fast over remote poolers
        void prisma.databaseSyncQueue
          .upsert({
            where: { id: item.id },
            create: {
              id: item.id,
              collection: item.collection,
              recordKey: item.recordKey,
              operation: item.operation,
              payload: (item.payload as any) ?? undefined,
              version: item.version ?? 1,
              status: 'SYNCED',
              syncedAt: now,
            },
            update: {
              status: 'SYNCED',
              syncedAt: now,
              errorMessage: null,
            },
          })
          .catch(() => {});
        resolvedFallbackKeys.add(`${item.collection}:${item.recordKey}`);
        onItemSynced?.(item.collection, item.recordKey, item.version ?? 1, 'synced');
        replayed += 1;
      } catch (err) {
        failed += 1;
        const msg = err instanceof Error ? err.message : String(err);
        if (isConflictReplayError(err)) {
          // Only drop orphaned child records or validation errors; never drop a live primary root entity still in MongoDB
          const isRootEntity =
            item.collection === 'users' ||
            item.collection === 'superadmin_users' ||
            item.collection === 'app_service_users' ||
            item.collection === 'organizations';
          const col = isRootEntity ? await getMongoCollection(item.collection) : null;
          const stillInMongo = col ? await col.findOne({ id: mongoEq(item.recordKey) }, { projection: { id: 1 } }) : null;
          if (isRootEntity && stillInMongo) {
            logger.warn(`Primary entity replay deferred due to transient dependency for ${item.collection}:${item.recordKey}`, {
              error: msg,
            });
            if (mongoQueueCol) {
              await mongoQueueCol.updateOne(
                { id: mongoEq(item.id) },
                { $set: { errorMessage: msg, updatedAt: new Date() } }
              );
            }
          } else {
            // Orphaned child or missing target in primary DB — mark as CONFLICT so it cannot poison live failover routing
            logger.warn(`Sync replay conflict (parent/target missing) for ${item.collection}:${item.recordKey}`, {
              error: msg,
            });
            if (mongoQueueCol) {
              await mongoQueueCol.updateOne(
                { id: mongoEq(item.id) },
                { $set: { status: 'CONFLICT', errorMessage: msg, updatedAt: new Date() } }
              );
            }
            resolvedFallbackKeys.add(`${item.collection}:${item.recordKey}`);
            onItemSynced?.(item.collection, item.recordKey, item.version ?? 1, 'conflict');
          }
        } else {
          logger.warn(`Sync replay failed for ${item.collection}:${item.recordKey}`, { error: msg });
          if (mongoQueueCol) {
            await mongoQueueCol.updateOne(
              { id: mongoEq(item.id) },
              { $set: { errorMessage: msg, updatedAt: new Date() } }
            );
          }
        }
      }
    }

    if (fallbackItems.length > 0 && resolvedFallbackKeys.size > 0) {
      saveFallbackFile(
        fallbackItems.filter((f) => !resolvedFallbackKeys.has(`${f.collection}:${f.recordKey}`))
      );
    }

    if (replayed > 0) {
      lastSyncAt = new Date().toISOString();
    }

    const remainingPending = await loadPendingSyncItemsFromDurableStore();
    return { replayed, failed, remaining: remainingPending.length };
  })();

  try {
    return await replayInFlight;
  } finally {
    replayInFlight = null;
  }
}

export function buildSyncItem(
  collection: string,
  recordKey: string,
  operation: 'upsert' | 'delete',
  payload?: Record<string, unknown>,
  version = 1
): PersistentSyncItem {
  const now = new Date();
  return {
    id: crypto.randomUUID(),
    collection,
    recordKey,
    operation,
    payload: payload ?? null,
    version,
    status: 'PENDING',
    createdAt: now,
    updatedAt: now,
    syncedAt: null,
  };
}
