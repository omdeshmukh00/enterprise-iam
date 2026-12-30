import crypto from 'crypto';
import {
  Application,
  ApplicationAuthenticationConfig,
  ApplicationBranding,
  ApplicationCredential,
  ApplicationEnvironment,
  ApplicationSession,
  ApplicationSsoConnection,
  ApplicationWaitlistEntry,
  AppServicePasswordResetToken,
  AppServiceSession,
  AppServiceUser,
  EmailVerificationToken,
  LoginOtp,
  Membership,
  MfaEnrollment,
  OAuthAuthorizationCode,
  OAuthClient,
  OAuthConsent,
  OAuthRefreshToken,
  Organization,
  OrganizationInvitation,
  PasswordResetToken,
  Service,
  ServiceAccess,
  Session,
  SuperAdminPasswordResetToken,
  SuperAdminRole,
  SuperAdminSession,
  SuperAdminUser,
  TenantRole,
  User,
  UserStatus,
} from '@prisma/client';
import { prisma } from '../config/database.js';
import { logger } from '../utils/logger.js';
import { getMongoCollection, markMongoHealth, markPostgresHealth, mongoEq, mongoIn, sanitizeMongoDoc } from './mongo.js';
import { ReadCache } from './readCache.js';
import {
  ensureSyncQueueHydrated,
  flushInFlightMirrors,
  getPendingSyncCount,
  getPendingSyncQueue,
  handlePostgresFailure,
  isForeignKeyError,
  isPostgresTransientError,
  mirrorToMongo,
  pendingSyncMap,
  readTimeoutMs,
  readWithFailover,
  recordPendingSync,
  resetPostgresCircuitBreaker,
  setResilientTimeouts,
  shouldTryPostgres,
  stripMongoId,
  trackMirror,
  triggerSyncReplay,
  withTimeout,
  writeEntityWithFailover,
  writeTimeoutMs,
} from './failoverHelpers.js';

export {
  flushInFlightMirrors,
  getPendingSyncCount,
  getPendingSyncQueue,
  isPostgresTransientError,
  resetPostgresCircuitBreaker,
  setResilientTimeouts,
  triggerSyncReplay,
};

export interface AuditLogDoc {
  id: string;
  timestamp: Date;
  actorUserId: string | null;
  actorSuperAdminId?: string | null;
  actorAppUserId?: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  status: string;
  ipAddress: string | null;
  userAgent: string | null;
  metadata: Record<string, unknown> | null;
}

export const ResilientStore = {
  users: {
    async findById(id: string): Promise<User | null> {
      return readWithFailover(
        'users.findById',
        'users',
        () => prisma.user.findUnique({ where: { id } }),
        async () => {
          const col = await getMongoCollection<User>('users');
          if (!col) return null;
          return stripMongoId(await col.findOne({ id: mongoEq(id) })) as User | null;
        },
        { cacheKey: `id:${id}` }
      );
    },

    async findByEmail(email: string): Promise<User | null> {
      const normalized = email.toLowerCase().trim();
      return readWithFailover(
        'users.findByEmail',
        'users',
        () => prisma.user.findUnique({ where: { email: normalized } }),
        async () => {
          const col = await getMongoCollection<User>('users');
          if (!col) return null;
          return stripMongoId(await col.findOne({ email: mongoEq(normalized) })) as User | null;
        },
        { cacheKey: `email:${normalized}` }
      );
    },

    async findByUsername(username: string): Promise<User | null> {
      const normalized = username.toLowerCase().trim();
      return readWithFailover(
        'users.findByUsername',
        'users',
        () => prisma.user.findUnique({ where: { username: normalized } }),
        async () => {
          const col = await getMongoCollection<User>('users');
          if (!col) return null;
          return stripMongoId(await col.findOne({ username: mongoEq(normalized) })) as User | null;
        },
        { cacheKey: `username:${normalized}` }
      );
    },

    async findByGoogleId(googleId: string): Promise<User | null> {
      return readWithFailover(
        'users.findByGoogleId',
        'users',
        () => prisma.user.findUnique({ where: { googleId } }),
        async () => {
          const col = await getMongoCollection<User>('users');
          if (!col) return null;
          return stripMongoId(await col.findOne({ googleId: mongoEq(googleId) })) as User | null;
        },
        { cacheKey: `google:${googleId}` }
      );
    },

    async findByIdentifier(identifier: string): Promise<User | null> {
      const clean = identifier.toLowerCase().trim();
      if (clean.includes('@')) {
        return this.findByEmail(clean);
      }
      return (await this.findByUsername(clean)) || (await this.findByEmail(clean));
    },

    async create(data: {
      email: string;
      username?: string | null;
      googleId?: string | null;
      avatarUrl?: string | null;
      passwordHash: string;
      firstName: string;
      lastName: string;
      role?: 'USER' | 'ADMIN';
      status?: 'ACTIVE' | 'SUSPENDED';
      emailVerified?: boolean;
      emailVerifiedAt?: Date | null;
    }): Promise<User> {
      const now = new Date();
      const doc: User = {
        id: crypto.randomUUID(),
        email: data.email.toLowerCase().trim(),
        username: data.username ? data.username.toLowerCase().trim() : null,
        googleId: data.googleId ?? null,
        avatarUrl: data.avatarUrl ?? null,
        passwordHash: data.passwordHash,
        firstName: data.firstName,
        lastName: data.lastName,
        role: data.role ?? 'USER',
        status: data.status ?? 'ACTIVE',
        emailVerified: data.emailVerified ?? false,
        emailVerifiedAt: data.emailVerifiedAt ?? null,
        totpEnabled: false,
        totpSecretEncrypted: null,
        totpPendingSecretEncrypted: null,
        totpVerifiedAt: null,
        totpLastUsedStep: null,
        lastLoginAt: null,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };

      return writeEntityWithFailover({
        context: 'users.create',
        collection: 'users',
        recordKey: doc.id,
        doc,
        pgWrite: () => prisma.user.create({ data: doc }),
      });
    },

    async update(id: string, patch: Partial<User>): Promise<User> {
      ReadCache.invalidateRelated('users');
      const { version: _ignoredVer, ...cleanPatch } = patch as Record<string, unknown>;
      const now = new Date();

      if (shouldTryPostgres() && !pendingSyncMap.has(`users:${id}`)) {
        const start = Date.now();
        try {
          const updated = await withTimeout(
            prisma.user.update({
              where: { id },
              data: { ...cleanPatch, version: { increment: 1 }, updatedAt: now } as any,
            }),
            writeTimeoutMs,
            'Postgres users.update'
          );
          markPostgresHealth(true, Date.now() - start);
          mirrorToMongo('users', updated);
          ReadCache.set('users', `id:${updated.id}`, updated);
          ReadCache.set('users', `email:${updated.email}`, updated);
          return updated;
        } catch (err) {
          const isNotFoundInPg =
            Boolean(err && typeof err === 'object' && (err as { code?: string }).code === 'P2025');
          if (!isNotFoundInPg && !isPostgresTransientError(err)) throw err;
          if (!isNotFoundInPg) handlePostgresFailure(err, 'users.update');
        }
      }

      const col = await getMongoCollection<User>('users');
      if (!col) throw new Error('Both PostgreSQL and MongoDB are unavailable.');
      const existingMongo = stripMongoId(await col.findOne({ id: mongoEq(id) })) as User | null;
      const nextVersion = (existingMongo?.version ?? 1) + 1;
      const updatedPatch = sanitizeMongoDoc({ ...cleanPatch, version: nextVersion, updatedAt: now });
      await col.updateOne({ id: mongoEq(id) }, { $set: updatedPatch });
      const updated = stripMongoId(await col.findOne({ id: mongoEq(id) })) as User | null;
      if (!updated) throw new Error(`User ${id} not found in MongoDB failover store.`);
      recordPendingSync('users', id, 'upsert', updated as unknown as Record<string, unknown>, nextVersion);
      return updated;
    },

    async listAll(options?: { limit?: number; offset?: number; search?: string; status?: string }) {
      const limit = options?.limit ?? 50;
      const offset = options?.offset ?? 0;
      const search = options?.search?.trim();
      const status = options?.status as 'ACTIVE' | 'SUSPENDED' | undefined;
      const cacheKey = `list:${limit}:${offset}:${status || ''}:${search || ''}`;

      const res = await readWithFailover(
        'users.listAll',
        'users',
        async () => {
          const where: Record<string, any> = {};
          if (status) where.status = status;
          if (search) {
            where.OR = [
              { email: { contains: search, mode: 'insensitive' } },
              { username: { contains: search, mode: 'insensitive' } },
              { firstName: { contains: search, mode: 'insensitive' } },
              { lastName: { contains: search, mode: 'insensitive' } },
            ];
          }
          const [users, total] = await Promise.all([
            prisma.user.findMany({ where, orderBy: { createdAt: 'desc' }, take: limit, skip: offset }),
            prisma.user.count({ where }),
          ]);
          return { users, total };
        },
        async () => {
          const col = await getMongoCollection<User>('users');
          if (!col) return { users: [], total: 0 };
          const filter: Record<string, any> = {};
          if (status === 'ACTIVE' || status === 'SUSPENDED') {
            filter.status = status === 'ACTIVE' ? { $eq: 'ACTIVE' } : { $eq: 'SUSPENDED' };
          }
          if (search) {
            const escaped = String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            filter.$or = [
              { email: { $regex: escaped, $options: 'i' } },
              { username: { $regex: escaped, $options: 'i' } },
              { firstName: { $regex: escaped, $options: 'i' } },
              { lastName: { $regex: escaped, $options: 'i' } },
            ];
          }
          const [users, total] = await Promise.all([
            col.find(filter).sort({ createdAt: -1 }).skip(offset).limit(limit).toArray(),
            col.countDocuments(filter),
          ]);
          return { users: users.map((u) => stripMongoId(u) as User), total };
        },
        { cacheKey, ttlMs: 10_000 }
      );
      return res ?? { users: [], total: 0 };
    },

    async getCounts(): Promise<{ totalUsers: number; activeUsers: number; suspendedUsers: number }> {
      const res = await readWithFailover(
        'users.getCounts',
        'users',
        async () => {
          const [totalUsers, activeUsers, suspendedUsers] = await Promise.all([
            prisma.user.count(),
            prisma.user.count({ where: { status: 'ACTIVE' } }),
            prisma.user.count({ where: { status: 'SUSPENDED' } }),
          ]);
          return { totalUsers, activeUsers, suspendedUsers };
        },
        async () => {
          const col = await getMongoCollection<User>('users');
          if (!col) return { totalUsers: 0, activeUsers: 0, suspendedUsers: 0 };
          const [totalUsers, activeUsers, suspendedUsers] = await Promise.all([
            col.countDocuments({}),
            col.countDocuments({ status: 'ACTIVE' }),
            col.countDocuments({ status: 'SUSPENDED' }),
          ]);
          return { totalUsers, activeUsers, suspendedUsers };
        },
        { cacheKey: 'counts', ttlMs: 10_000 }
      );
      return res ?? { totalUsers: 0, activeUsers: 0, suspendedUsers: 0 };
    },
  },

  sessions: {
    async create(data: {
      userId: string;
      tokenHash: string;
      expiresAt: Date;
      ipAddress?: string | null;
      userAgent?: string | null;
    }): Promise<Session> {
      const now = new Date();
      const doc: Session = {
        id: crypto.randomUUID(),
        userId: data.userId,
        tokenHash: data.tokenHash,
        expiresAt: data.expiresAt,
        lastActiveAt: now,
        createdAt: now,
        revokedAt: null,
        ipAddress: data.ipAddress ?? null,
        userAgent: data.userAgent ?? null,
      };

      return writeEntityWithFailover({
        context: 'sessions.create',
        collection: 'sessions',
        recordKey: doc.id,
        doc,
        allowFkSkip: true,
        parentPendingKeys: [`users:${doc.userId}`],
        pgWrite: () => prisma.session.create({ data: doc }),
      });
    },

    async findByTokenHashWithUser(tokenHash: string): Promise<{ session: Session; user: User } | null> {
      return readWithFailover(
        'sessions.findByTokenHashWithUser',
        'sessions',
        async () => {
          const row = await prisma.session.findUnique({
            where: { tokenHash },
            include: { user: true },
          });
          if (!row) return null;
          const { user, ...session } = row;
          return { session, user };
        },
        async () => {
          const sessionsCol = await getMongoCollection<Session>('sessions');
          const usersCol = await getMongoCollection<User>('users');
          if (!sessionsCol || !usersCol) return null;
          const session = stripMongoId(await sessionsCol.findOne({ tokenHash: mongoEq(tokenHash) })) as Session | null;
          if (!session) return null;
          const user = stripMongoId(await usersCol.findOne({ id: mongoEq(session.userId) })) as User | null;
          if (!user) return null;
          return { session, user };
        },
        { cacheKey: `token:${tokenHash}`, ttlMs: 60_000 }
      );
    },

    async listActiveForUser(userId: string): Promise<Session[]> {
      const now = new Date();
      const rows = await readWithFailover(
        'sessions.listActiveForUser',
        'sessions',
        () =>
          prisma.session.findMany({
            where: { userId, revokedAt: null, expiresAt: { gt: now } },
            orderBy: { lastActiveAt: 'desc' },
          }),
        async () => {
          const col = await getMongoCollection<Session>('sessions');
          if (!col) return [];
          const docs = await col
            .find({ userId: mongoEq(userId), revokedAt: null, expiresAt: { $gt: now } })
            .sort({ lastActiveAt: -1 })
            .toArray();
          return docs.map((d) => stripMongoId(d) as Session);
        },
        { cacheKey: `user:${userId}`, ttlMs: 10_000 }
      );
      return rows ?? [];
    },

    async listAllActive(limit = 50): Promise<Array<Session & { user?: Pick<User, 'id' | 'email' | 'firstName' | 'lastName'> }>> {
      const now = new Date();
      const rows = await readWithFailover(
        'sessions.listAllActive',
        'sessions',
        () =>
          prisma.session.findMany({
            where: { revokedAt: null, expiresAt: { gt: now } },
            include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
            orderBy: { lastActiveAt: 'desc' },
            take: limit,
          }),
        async () => {
          const col = await getMongoCollection<Session>('sessions');
          const uCol = await getMongoCollection<User>('users');
          if (!col) return [];
          const docs = await col
            .find({ revokedAt: null, expiresAt: { $gt: now } })
            .sort({ lastActiveAt: -1 })
            .limit(limit)
            .toArray();
          const uIds = docs.map((d) => d.userId);
          const users = uCol && uIds.length > 0 ? await uCol.find({ id: mongoIn(uIds) }).toArray() : [];
          const uMap = new Map(users.map((u) => [u.id, { id: u.id, email: u.email, firstName: u.firstName, lastName: u.lastName }]));
          return docs.map((d) => ({ ...(stripMongoId(d) as Session), user: uMap.get(d.userId) }));
        },
        { cacheKey: `all:${limit}`, ttlMs: 10_000 }
      );
      return rows ?? [];
    },

    async updateById(id: string, patch: Partial<Session>): Promise<void> {
      const safePatch = sanitizeMongoDoc(patch);
      if (shouldTryPostgres() && !pendingSyncMap.has(`sessions:${id}`)) {
        const start = Date.now();
        try {
          await withTimeout(prisma.session.update({ where: { id }, data: patch }), writeTimeoutMs, 'Postgres sessions.updateById');
          markPostgresHealth(true, Date.now() - start);
          trackMirror(
            (async () => {
              const col = await getMongoCollection<Session>('sessions');
              if (col) await col.updateOne({ id: mongoEq(id) }, { $set: safePatch });
            })()
          );
          return;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'sessions.updateById');
        }
      }

      const col = await getMongoCollection<Session>('sessions');
      if (col) {
        await col.updateOne({ id: mongoEq(id) }, { $set: safePatch });
        recordPendingSync('sessions', id, 'upsert', safePatch as Record<string, unknown>);
      }
    },

    async revokeByTokenHash(tokenHash: string): Promise<boolean> {
      ReadCache.invalidateRelated('sessions');
      const revokedAt = new Date();
      let handledByPg = false;

      if (shouldTryPostgres()) {
        const start = Date.now();
        try {
          await withTimeout(
            prisma.session.updateMany({ where: { tokenHash, revokedAt: null }, data: { revokedAt } }),
            writeTimeoutMs,
            'Postgres sessions.revokeByTokenHash'
          );
          markPostgresHealth(true, Date.now() - start);
          handledByPg = true;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'sessions.revokeByTokenHash');
        }
      }

      const mirrorPromise = (async () => {
        const col = await getMongoCollection<Session>('sessions');
        if (col) await col.updateMany({ tokenHash: mongoEq(tokenHash), revokedAt: null }, { $set: { revokedAt } });
      })();

      if (handledByPg) {
        trackMirror(mirrorPromise);
      } else {
        await mirrorPromise;
        recordPendingSync('sessions', `tokenHash:${tokenHash}`, 'upsert', { revokedAt });
      }
      return true;
    },

    async revokeById(sessionId: string, userId?: string): Promise<boolean> {
      ReadCache.invalidateRelated('sessions');
      const revokedAt = new Date();
      const where: { id: string; userId?: string; revokedAt: null } = {
        id: sessionId,
        revokedAt: null,
        ...(userId ? { userId } : {}),
      };

      let handledByPg = false;
      if (shouldTryPostgres()) {
        const start = Date.now();
        try {
          await withTimeout(prisma.session.updateMany({ where, data: { revokedAt } }), writeTimeoutMs, 'Postgres sessions.revokeById');
          markPostgresHealth(true, Date.now() - start);
          handledByPg = true;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'sessions.revokeById');
        }
      }

      const mirrorPromise = (async () => {
        const col = await getMongoCollection<Session>('sessions');
        if (col) {
          await col.updateMany(
            {
              id: mongoEq(sessionId),
              revokedAt: null,
              ...(userId ? { userId: mongoEq(userId) } : {}),
            },
            { $set: { revokedAt } }
          );
        }
      })();

      if (handledByPg) {
        trackMirror(mirrorPromise);
      } else {
        await mirrorPromise;
        recordPendingSync('sessions', sessionId, 'upsert', { revokedAt });
      }
      return true;
    },

    async revokeAllForUser(userId: string, exceptSessionId?: string): Promise<number> {
      ReadCache.invalidateRelated('sessions');
      const revokedAt = new Date();
      let count = 0;
      let handledByPg = false;

      if (shouldTryPostgres()) {
        const start = Date.now();
        try {
          const result = await withTimeout(
            prisma.session.updateMany({
              where: { userId, revokedAt: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
              data: { revokedAt },
            }),
            writeTimeoutMs,
            'Postgres sessions.revokeAllForUser'
          );
          markPostgresHealth(true, Date.now() - start);
          count = result.count;
          handledByPg = true;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'sessions.revokeAllForUser');
        }
      }

      const mirrorPromise = (async () => {
        const col = await getMongoCollection<Session>('sessions');
        if (!col) return 0;
        const res = await col.updateMany(
          { userId: mongoEq(userId), revokedAt: null, ...(exceptSessionId ? { id: { $ne: String(exceptSessionId) } } : {}) },
          { $set: { revokedAt } }
        );
        return res.modifiedCount;
      })();

      if (handledByPg) {
        trackMirror(mirrorPromise.then(() => undefined));
      } else {
        count = await mirrorPromise;
        recordPendingSync('sessions', `user:${userId}`, 'upsert', { revokedAt });
      }
      return count;
    },
  },

  appServiceUsers: {
    async findById(id: string): Promise<AppServiceUser | null> {
      return readWithFailover(
        'appServiceUsers.findById',
        'app_service_users',
        () => prisma.appServiceUser.findUnique({ where: { id } }),
        async () => {
          const col = await getMongoCollection<AppServiceUser>('app_service_users');
          if (!col) return null;
          return stripMongoId(await col.findOne({ id: mongoEq(id) })) as AppServiceUser | null;
        },
        { cacheKey: `id:${id}` }
      );
    },

    async findByEmail(applicationId: string, email: string): Promise<AppServiceUser | null> {
      const normalized = email.toLowerCase().trim();
      return readWithFailover(
        'appServiceUsers.findByEmail',
        'app_service_users',
        () =>
          prisma.appServiceUser.findUnique({
            where: { applicationId_email: { applicationId, email: normalized } },
          }),
        async () => {
          const col = await getMongoCollection<AppServiceUser>('app_service_users');
          if (!col) return null;
          return stripMongoId(
            await col.findOne({
              applicationId: mongoEq(applicationId),
              email: mongoEq(normalized),
            })
          ) as AppServiceUser | null;
        },
        { cacheKey: `appEmail:${applicationId}:${normalized}` }
      );
    },

    async findByUsername(applicationId: string, username: string): Promise<AppServiceUser | null> {
      const normalized = username.toLowerCase().trim();
      return readWithFailover(
        'appServiceUsers.findByUsername',
        'app_service_users',
        () =>
          prisma.appServiceUser.findUnique({
            where: { applicationId_username: { applicationId, username: normalized } },
          }),
        async () => {
          const col = await getMongoCollection<AppServiceUser>('app_service_users');
          if (!col) return null;
          return stripMongoId(
            await col.findOne({
              applicationId: mongoEq(applicationId),
              username: mongoEq(normalized),
            })
          ) as AppServiceUser | null;
        },
        { cacheKey: `appUname:${applicationId}:${normalized}` }
      );
    },

    async findByGoogleId(applicationId: string, googleId: string): Promise<AppServiceUser | null> {
      return readWithFailover(
        'appServiceUsers.findByGoogleId',
        'app_service_users',
        () =>
          prisma.appServiceUser.findUnique({
            where: { applicationId_googleId: { applicationId, googleId } },
          }),
        async () => {
          const col = await getMongoCollection<AppServiceUser>('app_service_users');
          if (!col) return null;
          return stripMongoId(
            await col.findOne({
              applicationId: mongoEq(applicationId),
              googleId: mongoEq(googleId),
            })
          ) as AppServiceUser | null;
        },
        { cacheKey: `appGoogle:${applicationId}:${googleId}` }
      );
    },

    async findByIdentifier(applicationId: string, identifier: string): Promise<AppServiceUser | null> {
      const clean = identifier.toLowerCase().trim();
      if (clean.includes('@')) {
        return this.findByEmail(applicationId, clean);
      }
      return (
        (await this.findByUsername(applicationId, clean)) ||
        (await this.findByEmail(applicationId, clean))
      );
    },

    async listByApplication(applicationId: string): Promise<AppServiceUser[]> {
      const rows = await readWithFailover(
        'appServiceUsers.listByApplication',
        'app_service_users',
        () =>
          prisma.appServiceUser.findMany({
            where: { applicationId },
            orderBy: { createdAt: 'desc' },
          }),
        async () => {
          const col = await getMongoCollection<AppServiceUser>('app_service_users');
          if (!col) return [];
          const docs = await col
            .find({ applicationId: mongoEq(applicationId) })
            .sort({ createdAt: -1 })
            .toArray();
          return docs.map((d) => stripMongoId(d) as AppServiceUser);
        },
        { cacheKey: `byApp:${applicationId}`, ttlMs: 30_000 }
      );
      return rows ?? [];
    },

    async listAll(options?: { search?: string; applicationId?: string; limit?: number }): Promise<AppServiceUser[]> {
      const limit = options?.limit ?? 100;
      const search = options?.search?.trim();
      const applicationId = options?.applicationId?.trim();
      const cacheKey = `listAll:${limit}:${applicationId || ''}:${search || ''}`;
      const rows = await readWithFailover(
        'appServiceUsers.listAll',
        'app_service_users',
        () =>
          prisma.appServiceUser.findMany({
            where: {
              ...(applicationId ? { applicationId } : {}),
              ...(search
                ? {
                    OR: [
                      { email: { contains: search, mode: 'insensitive' } },
                      { firstName: { contains: search, mode: 'insensitive' } },
                      { lastName: { contains: search, mode: 'insensitive' } },
                      { username: { contains: search, mode: 'insensitive' } },
                    ],
                  }
                : {}),
            },
            orderBy: { createdAt: 'desc' },
            take: limit,
          }),
        async () => {
          const col = await getMongoCollection<AppServiceUser>('app_service_users');
          if (!col) return [];
          const filter: Record<string, any> = applicationId ? { applicationId: mongoEq(applicationId) } : {};
          const docs = await col.find(filter).sort({ createdAt: -1 }).limit(limit * 2).toArray();
          const cleaned = docs.map((d) => stripMongoId(d) as AppServiceUser);
          const q = search?.toLowerCase();
          return (
            q
              ? cleaned.filter(
                  (u) =>
                    u.email.toLowerCase().includes(q) ||
                    u.firstName.toLowerCase().includes(q) ||
                    u.lastName.toLowerCase().includes(q) ||
                    (u.username || '').toLowerCase().includes(q)
                )
              : cleaned
          ).slice(0, limit);
        },
        { cacheKey, ttlMs: 15_000 }
      );
      return rows ?? [];
    },

    async create(data: {
      applicationId: string;
      organizationId?: string | null;
      email: string;
      username?: string | null;
      googleId?: string | null;
      avatarUrl?: string | null;
      passwordHash: string;
      firstName: string;
      lastName: string;
      role?: TenantRole;
      department?: string | null;
      allowedServices?: string[];
      status?: UserStatus;
      emailVerified?: boolean;
      emailVerifiedAt?: Date | null;
    }): Promise<AppServiceUser> {
      const now = new Date();
      const doc: AppServiceUser = {
        id: crypto.randomUUID(),
        applicationId: data.applicationId,
        organizationId: data.organizationId ?? null,
        email: data.email.toLowerCase().trim(),
        username: data.username?.toLowerCase().trim() ?? null,
        googleId: data.googleId ?? null,
        avatarUrl: data.avatarUrl ?? null,
        passwordHash: data.passwordHash,
        firstName: data.firstName.trim(),
        lastName: data.lastName.trim(),
        role: data.role ?? 'MEMBER',
        department: data.department ?? null,
        allowedServices: data.allowedServices ?? [],
        status: data.status ?? 'ACTIVE',
        emailVerified: data.emailVerified ?? false,
        emailVerifiedAt: data.emailVerifiedAt ?? null,
        totpEnabled: false,
        totpSecretEncrypted: null,
        totpPendingSecretEncrypted: null,
        totpVerifiedAt: null,
        totpLastUsedStep: null,
        recoveryCodeHashes: [],
        lastLoginAt: null,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };

      return writeEntityWithFailover({
        context: 'appServiceUsers.create',
        collection: 'app_service_users',
        recordKey: doc.id,
        doc,
        allowFkSkip: true,
        parentPendingKeys: [`applications:${doc.applicationId}`],
        pgWrite: () => prisma.appServiceUser.create({ data: doc }),
      });
    },

    async update(id: string, patch: Partial<AppServiceUser>): Promise<AppServiceUser> {
      ReadCache.invalidateRelated('app_service_users');
      const { version: _ignoredVer, ...cleanPatch } = patch as Record<string, unknown>;
      const now = new Date();

      if (shouldTryPostgres() && !pendingSyncMap.has(`app_service_users:${id}`)) {
        const start = Date.now();
        try {
          const updated = await withTimeout(
            prisma.appServiceUser.update({
              where: { id },
              data: { ...cleanPatch, version: { increment: 1 }, updatedAt: now } as any,
            }),
            writeTimeoutMs,
            'Postgres appServiceUsers.update'
          );
          markPostgresHealth(true, Date.now() - start);
          mirrorToMongo('app_service_users', updated);
          ReadCache.set('app_service_users', `id:${updated.id}`, updated);
          return updated;
        } catch (err) {
          const isNotFoundInPg =
            Boolean(err && typeof err === 'object' && (err as { code?: string }).code === 'P2025');
          if (!isNotFoundInPg && !isPostgresTransientError(err)) throw err;
          if (!isNotFoundInPg) handlePostgresFailure(err, 'appServiceUsers.update');
        }
      }

      const col = await getMongoCollection<AppServiceUser>('app_service_users');
      if (!col) throw new Error('Both PostgreSQL and MongoDB are unavailable.');
      const existingMongo = stripMongoId(await col.findOne({ id: mongoEq(id) })) as AppServiceUser | null;
      const nextVersion = (existingMongo?.version ?? 1) + 1;
      const updatedPatch = sanitizeMongoDoc({ ...cleanPatch, version: nextVersion, updatedAt: now });
      await col.updateOne({ id: mongoEq(id) }, { $set: updatedPatch });
      const updated = stripMongoId(await col.findOne({ id: mongoEq(id) })) as AppServiceUser | null;
      if (!updated) throw new Error(`AppServiceUser ${id} not found in MongoDB failover store.`);
      recordPendingSync(
        'app_service_users',
        id,
        'upsert',
        updated as unknown as Record<string, unknown>,
        nextVersion
      );
      return updated;
    },

    async delete(id: string): Promise<void> {
      ReadCache.invalidateRelated('app_service_users');
      let handledByPg = false;
      if (shouldTryPostgres()) {
        const start = Date.now();
        try {
          await withTimeout(
            prisma.appServiceUser.deleteMany({ where: { id } }),
            writeTimeoutMs,
            'Postgres appServiceUsers.delete'
          );
          markPostgresHealth(true, Date.now() - start);
          handledByPg = true;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'appServiceUsers.delete');
        }
      }

      const mirrorPromise = (async () => {
        const col = await getMongoCollection<AppServiceUser>('app_service_users');
        if (col) await col.deleteOne({ id: mongoEq(id) });
        const sCol = await getMongoCollection<AppServiceSession>('app_service_sessions');
        if (sCol) await sCol.deleteMany({ appUserId: mongoEq(id) });
      })();

      if (handledByPg) {
        trackMirror(mirrorPromise);
      } else {
        await mirrorPromise;
        recordPendingSync('app_service_users', id, 'delete', { id });
      }
    },
  },

  appServiceSessions: {
    async create(data: {
      appUserId: string;
      applicationId: string;
      tokenHash: string;
      expiresAt: Date;
      ipAddress?: string | null;
      userAgent?: string | null;
    }): Promise<AppServiceSession> {
      const now = new Date();
      const doc: AppServiceSession = {
        id: crypto.randomUUID(),
        appUserId: data.appUserId,
        applicationId: data.applicationId,
        tokenHash: data.tokenHash,
        expiresAt: data.expiresAt,
        lastActiveAt: now,
        createdAt: now,
        revokedAt: null,
        ipAddress: data.ipAddress ?? null,
        userAgent: data.userAgent ?? null,
      };

      return writeEntityWithFailover({
        context: 'appServiceSessions.create',
        collection: 'app_service_sessions',
        recordKey: doc.id,
        doc,
        allowFkSkip: true,
        parentPendingKeys: [
          `app_service_users:${doc.appUserId}`,
          `applications:${doc.applicationId}`,
        ],
        pgWrite: () => prisma.appServiceSession.create({ data: doc }),
      });
    },

    async findByTokenHashWithUser(
      tokenHash: string
    ): Promise<{ session: AppServiceSession; appUser: AppServiceUser } | null> {
      return readWithFailover(
        'appServiceSessions.findByTokenHashWithUser',
        'app_service_sessions',
        async () => {
          const row = await prisma.appServiceSession.findUnique({
            where: { tokenHash },
            include: { appUser: true },
          });
          if (!row) return null;
          const { appUser, ...session } = row;
          return { session, appUser };
        },
        async () => {
          const sCol = await getMongoCollection<AppServiceSession>('app_service_sessions');
          const uCol = await getMongoCollection<AppServiceUser>('app_service_users');
          if (!sCol || !uCol) return null;
          const session = stripMongoId(
            await sCol.findOne({ tokenHash: mongoEq(tokenHash) })
          ) as AppServiceSession | null;
          if (!session) return null;
          const appUser = stripMongoId(
            await uCol.findOne({ id: mongoEq(session.appUserId) })
          ) as AppServiceUser | null;
          if (!appUser) return null;
          return { session, appUser };
        },
        { cacheKey: `token:${tokenHash}`, ttlMs: 60_000 }
      );
    },

    async updateById(id: string, patch: Partial<AppServiceSession>): Promise<void> {
      const safePatch = sanitizeMongoDoc(patch);
      if (shouldTryPostgres() && !pendingSyncMap.has(`app_service_sessions:${id}`)) {
        const start = Date.now();
        try {
          await withTimeout(
            prisma.appServiceSession.update({ where: { id }, data: patch }),
            writeTimeoutMs,
            'Postgres appServiceSessions.updateById'
          );
          markPostgresHealth(true, Date.now() - start);
          trackMirror(
            (async () => {
              const col = await getMongoCollection<AppServiceSession>('app_service_sessions');
              if (col) await col.updateOne({ id: mongoEq(id) }, { $set: safePatch });
            })()
          );
          return;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'appServiceSessions.updateById');
        }
      }

      const col = await getMongoCollection<AppServiceSession>('app_service_sessions');
      if (col) {
        await col.updateOne({ id: mongoEq(id) }, { $set: safePatch });
        recordPendingSync('app_service_sessions', id, 'upsert', safePatch as Record<string, unknown>);
      }
    },

    async revokeByTokenHash(tokenHash: string): Promise<boolean> {
      ReadCache.invalidateRelated('app_service_sessions');
      const revokedAt = new Date();
      let handledByPg = false;

      if (shouldTryPostgres()) {
        const start = Date.now();
        try {
          await withTimeout(
            prisma.appServiceSession.updateMany({
              where: { tokenHash, revokedAt: null },
              data: { revokedAt },
            }),
            writeTimeoutMs,
            'Postgres appServiceSessions.revokeByTokenHash'
          );
          markPostgresHealth(true, Date.now() - start);
          handledByPg = true;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'appServiceSessions.revokeByTokenHash');
        }
      }

      const mirrorPromise = (async () => {
        const col = await getMongoCollection<AppServiceSession>('app_service_sessions');
        if (col) {
          await col.updateMany(
            { tokenHash: mongoEq(tokenHash), revokedAt: null },
            { $set: { revokedAt } }
          );
        }
      })();

      if (handledByPg) {
        trackMirror(mirrorPromise);
      } else {
        await mirrorPromise;
        recordPendingSync('app_service_sessions', `tokenHash:${tokenHash}`, 'upsert', { revokedAt });
      }
      return true;
    },

    async revokeAllForUser(appUserId: string, exceptSessionId?: string): Promise<number> {
      ReadCache.invalidateRelated('app_service_sessions');
      const revokedAt = new Date();
      const where: Record<string, any> = {
        appUserId,
        revokedAt: null,
        ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
      };
      let revokedCount = 0;

      if (shouldTryPostgres()) {
        const start = Date.now();
        try {
          const result = await withTimeout(
            prisma.appServiceSession.updateMany({ where, data: { revokedAt } }),
            writeTimeoutMs,
            'Postgres appServiceSessions.revokeAll'
          );
          markPostgresHealth(true, Date.now() - start);
          revokedCount = result.count;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'appServiceSessions.revokeAll');
        }
      }

      const col = await getMongoCollection<AppServiceSession>('app_service_sessions');
      if (col) {
        const filter: Record<string, any> = {
          appUserId: mongoEq(appUserId),
          revokedAt: null,
          ...(exceptSessionId ? { id: { $ne: exceptSessionId } } : {}),
        };
        const mRes = await col.updateMany(filter, { $set: { revokedAt } });
        if (mRes.modifiedCount > revokedCount) revokedCount = mRes.modifiedCount;
      }

      if (!shouldTryPostgres()) {
        recordPendingSync('app_service_sessions', `appUser:${appUserId}`, 'upsert', { revokedAt });
      }
      return revokedCount;
    },
  },

  appServicePasswordResetTokens: {
    async createForUser(
      appUserId: string,
      tokenHash: string,
      expiresAt: Date
    ): Promise<AppServicePasswordResetToken> {
      const now = new Date();
      const doc: AppServicePasswordResetToken = {
        id: crypto.randomUUID(),
        appUserId,
        tokenHash,
        expiresAt,
        usedAt: null,
        createdAt: now,
      };

      if (shouldTryPostgres() && !pendingSyncMap.has(`app_service_users:${appUserId}`)) {
        const start = Date.now();
        try {
          await withTimeout(
            prisma.appServicePasswordResetToken.updateMany({
              where: { appUserId, usedAt: null },
              data: { usedAt: now },
            }),
            writeTimeoutMs,
            'Postgres appServicePasswordReset.invalidate'
          );
          const created = await withTimeout(
            prisma.appServicePasswordResetToken.create({ data: doc }),
            writeTimeoutMs,
            'Postgres appServicePasswordReset.create'
          );
          markPostgresHealth(true, Date.now() - start);
          trackMirror(
            (async () => {
              const col = await getMongoCollection<AppServicePasswordResetToken>(
                'app_service_password_reset_tokens'
              );
              if (col) {
                await col.updateMany(
                  { appUserId: mongoEq(appUserId), usedAt: null },
                  { $set: { usedAt: now } }
                );
                await col.updateOne(
                  { id: mongoEq(created.id) },
                  { $set: sanitizeMongoDoc(created) },
                  { upsert: true }
                );
              }
            })()
          );
          return created;
        } catch (err) {
          if (!isForeignKeyError(err)) {
            if (!isPostgresTransientError(err)) throw err;
            handlePostgresFailure(err, 'appServicePasswordReset.create');
          }
        }
      }

      const col = await getMongoCollection<AppServicePasswordResetToken>(
        'app_service_password_reset_tokens'
      );
      if (!col) throw new Error('Both PostgreSQL and MongoDB are unavailable.');
      await col.updateMany({ appUserId: mongoEq(appUserId), usedAt: null }, { $set: { usedAt: now } });
      await col.insertOne(sanitizeMongoDoc(doc));
      recordPendingSync(
        'app_service_password_reset_tokens',
        doc.id,
        'upsert',
        doc as unknown as Record<string, unknown>
      );
      return doc;
    },

    async findByTokenHash(
      tokenHash: string
    ): Promise<(AppServicePasswordResetToken & { appUser: AppServiceUser }) | null> {
      return readWithFailover(
        'appServicePasswordReset.find',
        'app_service_password_reset_tokens',
        () =>
          prisma.appServicePasswordResetToken.findUnique({
            where: { tokenHash },
            include: { appUser: true },
          }),
        async () => {
          const col = await getMongoCollection<AppServicePasswordResetToken>(
            'app_service_password_reset_tokens'
          );
          const uCol = await getMongoCollection<AppServiceUser>('app_service_users');
          if (!col || !uCol) return null;
          const rec = stripMongoId(
            await col.findOne({ tokenHash: mongoEq(tokenHash) })
          ) as AppServicePasswordResetToken | null;
          if (!rec) return null;
          const appUser = stripMongoId(
            await uCol.findOne({ id: mongoEq(rec.appUserId) })
          ) as AppServiceUser | null;
          return appUser ? { ...rec, appUser } : null;
        }
      );
    },

    async markUsed(id: string): Promise<void> {
      const usedAt = new Date();
      let handledByPg = false;
      if (shouldTryPostgres()) {
        try {
          const res = await withTimeout(
            prisma.appServicePasswordResetToken.updateMany({ where: { id }, data: { usedAt } }),
            writeTimeoutMs,
            'Postgres appServicePasswordReset.markUsed'
          );
          handledByPg = res.count > 0;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'appServicePasswordReset.markUsed');
        }
      }
      const col = await getMongoCollection<AppServicePasswordResetToken>(
        'app_service_password_reset_tokens'
      );
      if (col) await col.updateOne({ id: mongoEq(id) }, { $set: { usedAt } });
      if (!handledByPg) {
        recordPendingSync('app_service_password_reset_tokens', id, 'upsert', { usedAt });
      }
    },
  },

  superAdmins: {
    async findById(id: string): Promise<SuperAdminUser | null> {
      return readWithFailover(
        'superAdmins.findById',
        'superadmin_users',
        () => prisma.superAdminUser.findUnique({ where: { id } }),
        async () => {
          const col = await getMongoCollection<SuperAdminUser>('superadmin_users');
          if (!col) return null;
          return stripMongoId(await col.findOne({ id: mongoEq(id) })) as SuperAdminUser | null;
        },
        { cacheKey: `id:${id}` }
      );
    },

    async findByEmail(email: string): Promise<SuperAdminUser | null> {
      const normalized = email.toLowerCase().trim();
      return readWithFailover(
        'superAdmins.findByEmail',
        'superadmin_users',
        () => prisma.superAdminUser.findUnique({ where: { email: normalized } }),
        async () => {
          const col = await getMongoCollection<SuperAdminUser>('superadmin_users');
          if (!col) return null;
          return stripMongoId(await col.findOne({ email: mongoEq(normalized) })) as SuperAdminUser | null;
        },
        { cacheKey: `email:${normalized}` }
      );
    },

    async listAll(): Promise<SuperAdminUser[]> {
      const rows = await readWithFailover(
        'superAdmins.listAll',
        'superadmin_users',
        () => prisma.superAdminUser.findMany({ orderBy: { createdAt: 'asc' } }),
        async () => {
          const col = await getMongoCollection<SuperAdminUser>('superadmin_users');
          if (!col) return [];
          const docs = await col.find({}).sort({ createdAt: 1 }).toArray();
          return docs.map((d) => stripMongoId(d) as SuperAdminUser);
        },
        { cacheKey: 'all', ttlMs: 10_000 }
      );
      return rows ?? [];
    },

    async create(data: {
      email: string;
      passwordHash: string;
      firstName: string;
      lastName: string;
      role?: SuperAdminRole;
      status?: UserStatus;
      createdById?: string | null;
    }): Promise<SuperAdminUser> {
      const now = new Date();
      const doc: SuperAdminUser = {
        id: crypto.randomUUID(),
        email: data.email.toLowerCase().trim(),
        passwordHash: data.passwordHash,
        firstName: data.firstName.trim(),
        lastName: data.lastName.trim(),
        role: data.role ?? 'VIEWER',
        status: data.status ?? 'ACTIVE',
        totpEnabled: false,
        totpSecretEncrypted: null,
        totpPendingSecretEncrypted: null,
        totpVerifiedAt: null,
        totpLastUsedStep: null,
        recoveryCodeHashes: [],
        createdById: data.createdById ?? null,
        lastLoginAt: null,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };

      return writeEntityWithFailover({
        context: 'superAdmins.create',
        collection: 'superadmin_users',
        recordKey: doc.id,
        doc,
        allowFkSkip: true,
        pgWrite: () => prisma.superAdminUser.create({ data: doc }),
      });
    },

    async update(id: string, patch: Partial<SuperAdminUser>): Promise<SuperAdminUser> {
      ReadCache.invalidateRelated('superadmin_users');
      const { version: _ignoredVer, ...cleanPatch } = patch as Record<string, unknown>;
      const now = new Date();

      if (shouldTryPostgres() && !pendingSyncMap.has(`superadmin_users:${id}`)) {
        const start = Date.now();
        try {
          const updated = await withTimeout(
            prisma.superAdminUser.update({
              where: { id },
              data: { ...cleanPatch, version: { increment: 1 }, updatedAt: now } as any,
            }),
            writeTimeoutMs,
            'Postgres superAdmins.update'
          );
          markPostgresHealth(true, Date.now() - start);
          mirrorToMongo('superadmin_users', updated);
          ReadCache.set('superadmin_users', `id:${updated.id}`, updated);
          ReadCache.set('superadmin_users', `email:${updated.email}`, updated);
          return updated;
        } catch (err) {
          const isNotFoundInPg =
            Boolean(err && typeof err === 'object' && (err as { code?: string }).code === 'P2025');
          if (!isNotFoundInPg && !isPostgresTransientError(err)) throw err;
          if (!isNotFoundInPg) handlePostgresFailure(err, 'superAdmins.update');
        }
      }

      const col = await getMongoCollection<SuperAdminUser>('superadmin_users');
      if (!col) throw new Error('Both PostgreSQL and MongoDB are unavailable.');
      const existingMongo = stripMongoId(await col.findOne({ id: mongoEq(id) })) as SuperAdminUser | null;
      const nextVersion = (existingMongo?.version ?? 1) + 1;
      const updatedPatch = sanitizeMongoDoc({ ...cleanPatch, version: nextVersion, updatedAt: now });
      await col.updateOne({ id: mongoEq(id) }, { $set: updatedPatch });
      const updated = stripMongoId(await col.findOne({ id: mongoEq(id) })) as SuperAdminUser | null;
      if (!updated) throw new Error(`Superadmin ${id} not found in MongoDB failover store.`);
      recordPendingSync(
        'superadmin_users',
        id,
        'upsert',
        updated as unknown as Record<string, unknown>,
        nextVersion
      );
      return updated;
    },

    async delete(id: string): Promise<void> {
      ReadCache.invalidateRelated('superadmin_users');
      let handledByPg = false;
      if (shouldTryPostgres()) {
        const start = Date.now();
        try {
          await withTimeout(
            prisma.superAdminUser.deleteMany({ where: { id } }),
            writeTimeoutMs,
            'Postgres superAdmins.delete'
          );
          markPostgresHealth(true, Date.now() - start);
          handledByPg = true;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'superAdmins.delete');
        }
      }

      const mirrorPromise = (async () => {
        const col = await getMongoCollection<SuperAdminUser>('superadmin_users');
        if (col) await col.deleteOne({ id: mongoEq(id) });
        const sCol = await getMongoCollection<SuperAdminSession>('superadmin_sessions');
        if (sCol) await sCol.deleteMany({ superAdminId: mongoEq(id) });
      })();

      if (handledByPg) {
        trackMirror(mirrorPromise);
      } else {
        await mirrorPromise;
        recordPendingSync('superadmin_users', id, 'delete', { id });
      }
    },
  },

  superAdminSessions: {
    async create(data: {
      superAdminId: string;
      tokenHash: string;
      expiresAt: Date;
      ipAddress?: string | null;
      userAgent?: string | null;
    }): Promise<SuperAdminSession> {
      const now = new Date();
      const doc: SuperAdminSession = {
        id: crypto.randomUUID(),
        superAdminId: data.superAdminId,
        tokenHash: data.tokenHash,
        expiresAt: data.expiresAt,
        lastActiveAt: now,
        createdAt: now,
        revokedAt: null,
        ipAddress: data.ipAddress ?? null,
        userAgent: data.userAgent ?? null,
      };

      return writeEntityWithFailover({
        context: 'superAdminSessions.create',
        collection: 'superadmin_sessions',
        recordKey: doc.id,
        doc,
        allowFkSkip: true,
        parentPendingKeys: [`superadmin_users:${doc.superAdminId}`],
        pgWrite: () => prisma.superAdminSession.create({ data: doc }),
      });
    },

    async findByTokenHashWithSuperAdmin(
      tokenHash: string
    ): Promise<{ session: SuperAdminSession; superAdmin: SuperAdminUser } | null> {
      return readWithFailover(
        'superAdminSessions.findByTokenHashWithSuperAdmin',
        'superadmin_sessions',
        async () => {
          const row = await prisma.superAdminSession.findUnique({
            where: { tokenHash },
            include: { superAdmin: true },
          });
          if (!row) return null;
          const { superAdmin, ...session } = row;
          return { session, superAdmin };
        },
        async () => {
          const sCol = await getMongoCollection<SuperAdminSession>('superadmin_sessions');
          const aCol = await getMongoCollection<SuperAdminUser>('superadmin_users');
          if (!sCol || !aCol) return null;
          const session = stripMongoId(await sCol.findOne({ tokenHash: mongoEq(tokenHash) })) as SuperAdminSession | null;
          if (!session) return null;
          const superAdmin = stripMongoId(
            await aCol.findOne({ id: mongoEq(session.superAdminId) })
          ) as SuperAdminUser | null;
          if (!superAdmin) return null;
          return { session, superAdmin };
        },
        { cacheKey: `token:${tokenHash}`, ttlMs: 60_000 }
      );
    },

    async updateById(id: string, patch: Partial<SuperAdminSession>): Promise<void> {
      const safePatch = sanitizeMongoDoc(patch);
      if (shouldTryPostgres() && !pendingSyncMap.has(`superadmin_sessions:${id}`)) {
        const start = Date.now();
        try {
          await withTimeout(
            prisma.superAdminSession.update({ where: { id }, data: patch }),
            writeTimeoutMs,
            'Postgres superAdminSessions.updateById'
          );
          markPostgresHealth(true, Date.now() - start);
          trackMirror(
            (async () => {
              const col = await getMongoCollection<SuperAdminSession>('superadmin_sessions');
              if (col) await col.updateOne({ id: mongoEq(id) }, { $set: safePatch });
            })()
          );
          return;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'superAdminSessions.updateById');
        }
      }

      const col = await getMongoCollection<SuperAdminSession>('superadmin_sessions');
      if (col) {
        await col.updateOne({ id: mongoEq(id) }, { $set: safePatch });
        recordPendingSync('superadmin_sessions', id, 'upsert', safePatch as Record<string, unknown>);
      }
    },

    async revokeByTokenHash(tokenHash: string): Promise<boolean> {
      ReadCache.invalidateRelated('superadmin_sessions');
      const revokedAt = new Date();
      let handledByPg = false;

      if (shouldTryPostgres()) {
        const start = Date.now();
        try {
          await withTimeout(
            prisma.superAdminSession.updateMany({ where: { tokenHash, revokedAt: null }, data: { revokedAt } }),
            writeTimeoutMs,
            'Postgres superAdminSessions.revokeByTokenHash'
          );
          markPostgresHealth(true, Date.now() - start);
          handledByPg = true;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'superAdminSessions.revokeByTokenHash');
        }
      }

      const mirrorPromise = (async () => {
        const col = await getMongoCollection<SuperAdminSession>('superadmin_sessions');
        if (col) await col.updateMany({ tokenHash: mongoEq(tokenHash), revokedAt: null }, { $set: { revokedAt } });
      })();

      if (handledByPg) {
        trackMirror(mirrorPromise);
      } else {
        await mirrorPromise;
        recordPendingSync('superadmin_sessions', `tokenHash:${tokenHash}`, 'upsert', { revokedAt });
      }
      return true;
    },

    async revokeAllForSuperAdmin(superAdminId: string, exceptSessionId?: string): Promise<number> {
      ReadCache.invalidateRelated('superadmin_sessions');
      const revokedAt = new Date();
      let count = 0;
      let handledByPg = false;

      if (shouldTryPostgres()) {
        const start = Date.now();
        try {
          const result = await withTimeout(
            prisma.superAdminSession.updateMany({
              where: {
                superAdminId,
                revokedAt: null,
                ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
              },
              data: { revokedAt },
            }),
            writeTimeoutMs,
            'Postgres superAdminSessions.revokeAllForSuperAdmin'
          );
          markPostgresHealth(true, Date.now() - start);
          count = result.count;
          handledByPg = true;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'superAdminSessions.revokeAllForSuperAdmin');
        }
      }

      const mirrorPromise = (async () => {
        const col = await getMongoCollection<SuperAdminSession>('superadmin_sessions');
        if (!col) return 0;
        const res = await col.updateMany(
          { superAdminId: mongoEq(superAdminId), revokedAt: null, ...(exceptSessionId ? { id: { $ne: String(exceptSessionId) } } : {}) },
          { $set: { revokedAt } }
        );
        return res.modifiedCount;
      })();

      if (handledByPg) {
        trackMirror(mirrorPromise.then(() => undefined));
      } else {
        count = await mirrorPromise;
        recordPendingSync('superadmin_sessions', `superAdmin:${superAdminId}`, 'upsert', { revokedAt });
      }
      return count;
    },
  },

  loginOtps: {
    async invalidateAndCreate(email: string, codeHash: string, expiresAt: Date): Promise<LoginOtp> {
      const normalized = email.toLowerCase().trim();
      const now = new Date();
      const doc: LoginOtp = {
        id: crypto.randomUUID(),
        email: normalized,
        codeHash,
        attempts: 0,
        expiresAt,
        usedAt: null,
        createdAt: now,
      };

      if (shouldTryPostgres()) {
        const start = Date.now();
        try {
          await withTimeout(
            prisma.loginOtp.updateMany({ where: { email: normalized, usedAt: null }, data: { usedAt: now } }),
            writeTimeoutMs,
            'Postgres loginOtps.invalidate'
          );
          const created = await withTimeout(
            prisma.loginOtp.create({ data: doc }),
            writeTimeoutMs,
            'Postgres loginOtps.create'
          );
          markPostgresHealth(true, Date.now() - start);
          trackMirror(
            (async () => {
              const col = await getMongoCollection<LoginOtp>('login_otps');
              if (col) {
                await col.updateMany({ email: mongoEq(normalized), usedAt: null }, { $set: { usedAt: now } });
                await col.updateOne({ id: mongoEq(created.id) }, { $set: sanitizeMongoDoc(created) }, { upsert: true });
              }
            })()
          );
          return created;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'loginOtps.create');
        }
      }

      const col = await getMongoCollection<LoginOtp>('login_otps');
      if (!col) throw new Error('Both PostgreSQL and MongoDB are unavailable.');
      await col.updateMany({ email: mongoEq(normalized), usedAt: null }, { $set: { usedAt: now } });
      await col.insertOne(sanitizeMongoDoc(doc));
      recordPendingSync('login_otps', doc.id, 'upsert', doc as unknown as Record<string, unknown>);
      return doc;
    },

    async findLatestUnusedForEmail(email: string): Promise<LoginOtp | null> {
      const normalized = email.toLowerCase().trim();
      return readWithFailover(
        'loginOtps.findLatest',
        'login_otps',
        () => prisma.loginOtp.findFirst({ where: { email: normalized, usedAt: null }, orderBy: { createdAt: 'desc' } }),
        async () => {
          const col = await getMongoCollection<LoginOtp>('login_otps');
          if (!col) return null;
          return stripMongoId(
            await col.findOne({ email: mongoEq(normalized), usedAt: null }, { sort: { createdAt: -1 } })
          ) as LoginOtp | null;
        }
      );
    },

    async markUsed(id: string): Promise<void> {
      const usedAt = new Date();
      let handledByPg = false;
      if (shouldTryPostgres()) {
        try {
          await withTimeout(prisma.loginOtp.updateMany({ where: { id }, data: { usedAt } }), writeTimeoutMs, 'Postgres loginOtps.markUsed');
          handledByPg = true;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'loginOtps.markUsed');
        }
      }
      const col = await getMongoCollection<LoginOtp>('login_otps');
      if (col) await col.updateOne({ id: mongoEq(id) }, { $set: { usedAt } });
      if (!handledByPg) recordPendingSync('login_otps', id, 'upsert', { usedAt });
    },

    async incrementAttempts(id: string, nextAttempts: number, invalidate = false): Promise<void> {
      const patch = invalidate ? { attempts: nextAttempts, usedAt: new Date() } : { attempts: nextAttempts };
      let handledByPg = false;
      if (shouldTryPostgres()) {
        try {
          await withTimeout(prisma.loginOtp.updateMany({ where: { id }, data: patch }), writeTimeoutMs, 'Postgres loginOtps.attempts');
          handledByPg = true;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'loginOtps.attempts');
        }
      }
      const col = await getMongoCollection<LoginOtp>('login_otps');
      if (col) await col.updateOne({ id: mongoEq(id) }, { $set: sanitizeMongoDoc(patch) });
      if (!handledByPg) recordPendingSync('login_otps', id, 'upsert', patch);
    },
  },

  passwordResetTokens: {
    async invalidateAndCreate(userId: string, tokenHash: string, expiresAt: Date): Promise<PasswordResetToken> {
      const now = new Date();
      const doc: PasswordResetToken = {
        id: crypto.randomUUID(),
        userId,
        tokenHash,
        expiresAt,
        usedAt: null,
        createdAt: now,
      };
      if (shouldTryPostgres() && !pendingSyncMap.has(`users:${userId}`)) {
        try {
          await withTimeout(
            prisma.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: now } }),
            writeTimeoutMs,
            'Postgres passwordReset.invalidate'
          );
          const created = await withTimeout(prisma.passwordResetToken.create({ data: doc }), writeTimeoutMs, 'Postgres passwordReset.create');
          trackMirror(
            (async () => {
              const col = await getMongoCollection<PasswordResetToken>('password_reset_tokens');
              if (col) {
                await col.updateMany({ userId: mongoEq(userId), usedAt: null }, { $set: { usedAt: now } });
                await col.updateOne({ id: mongoEq(created.id) }, { $set: sanitizeMongoDoc(created) }, { upsert: true });
              }
            })()
          );
          return created;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'passwordReset.create');
        }
      }
      const col = await getMongoCollection<PasswordResetToken>('password_reset_tokens');
      if (!col) throw new Error('Both PostgreSQL and MongoDB are unavailable.');
      await col.updateMany({ userId: mongoEq(userId), usedAt: null }, { $set: { usedAt: now } });
      await col.insertOne(sanitizeMongoDoc(doc));
      recordPendingSync('password_reset_tokens', doc.id, 'upsert', doc as unknown as Record<string, unknown>);
      return doc;
    },

    async findByTokenHashWithUser(tokenHash: string): Promise<(PasswordResetToken & { user: User }) | null> {
      return readWithFailover(
        'passwordReset.find',
        'password_reset_tokens',
        () => prisma.passwordResetToken.findUnique({ where: { tokenHash }, include: { user: true } }),
        async () => {
          const col = await getMongoCollection<PasswordResetToken>('password_reset_tokens');
          const uCol = await getMongoCollection<User>('users');
          if (!col || !uCol) return null;
          const rec = stripMongoId(await col.findOne({ tokenHash: mongoEq(tokenHash) })) as PasswordResetToken | null;
          if (!rec) return null;
          const user = stripMongoId(await uCol.findOne({ id: mongoEq(rec.userId) })) as User | null;
          return user ? { ...rec, user } : null;
        }
      );
    },

    async markUsed(id: string): Promise<void> {
      const usedAt = new Date();
      let handledByPg = false;
      if (shouldTryPostgres()) {
        try {
          const res = await withTimeout(
            prisma.passwordResetToken.updateMany({ where: { id }, data: { usedAt } }),
            writeTimeoutMs,
            'Postgres passwordReset.markUsed'
          );
          handledByPg = res.count > 0;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'passwordReset.markUsed');
        }
      }
      const col = await getMongoCollection<PasswordResetToken>('password_reset_tokens');
      if (col) await col.updateOne({ id: mongoEq(id) }, { $set: { usedAt } });
      if (!handledByPg) recordPendingSync('password_reset_tokens', id, 'upsert', { usedAt });
    },
  },

  superAdminPasswordResetTokens: {
    async invalidateAndCreate(
      superAdminId: string,
      tokenHash: string,
      expiresAt: Date
    ): Promise<SuperAdminPasswordResetToken> {
      const now = new Date();
      const doc: SuperAdminPasswordResetToken = {
        id: crypto.randomUUID(),
        superAdminId,
        tokenHash,
        expiresAt,
        usedAt: null,
        createdAt: now,
      };
      if (shouldTryPostgres() && !pendingSyncMap.has(`superadmin_users:${superAdminId}`)) {
        try {
          await withTimeout(
            prisma.superAdminPasswordResetToken.updateMany({
              where: { superAdminId, usedAt: null },
              data: { usedAt: now },
            }),
            writeTimeoutMs,
            'Postgres superAdminPasswordReset.invalidate'
          );
          const created = await withTimeout(
            prisma.superAdminPasswordResetToken.create({ data: doc }),
            writeTimeoutMs,
            'Postgres superAdminPasswordReset.create'
          );
          trackMirror(
            (async () => {
              const col = await getMongoCollection<SuperAdminPasswordResetToken>(
                'superadmin_password_reset_tokens'
              );
              if (col) {
                await col.updateMany({ superAdminId: mongoEq(superAdminId), usedAt: null }, { $set: { usedAt: now } });
                await col.updateOne({ id: mongoEq(created.id) }, { $set: sanitizeMongoDoc(created) }, { upsert: true });
              }
            })()
          );
          return created;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'superAdminPasswordReset.create');
        }
      }
      const col = await getMongoCollection<SuperAdminPasswordResetToken>(
        'superadmin_password_reset_tokens'
      );
      if (!col) throw new Error('Both PostgreSQL and MongoDB are unavailable.');
      await col.updateMany({ superAdminId: mongoEq(superAdminId), usedAt: null }, { $set: { usedAt: now } });
      await col.insertOne(sanitizeMongoDoc(doc));
      recordPendingSync(
        'superadmin_password_reset_tokens',
        doc.id,
        'upsert',
        doc as unknown as Record<string, unknown>
      );
      return doc;
    },

    async findByTokenHashWithSuperAdmin(
      tokenHash: string
    ): Promise<(SuperAdminPasswordResetToken & { superAdmin: SuperAdminUser }) | null> {
      return readWithFailover(
        'superAdminPasswordReset.find',
        'superadmin_password_reset_tokens',
        () =>
          prisma.superAdminPasswordResetToken.findUnique({
            where: { tokenHash },
            include: { superAdmin: true },
          }),
        async () => {
          const col = await getMongoCollection<SuperAdminPasswordResetToken>(
            'superadmin_password_reset_tokens'
          );
          const saCol = await getMongoCollection<SuperAdminUser>('superadmin_users');
          if (!col || !saCol) return null;
          const rec = stripMongoId(
            await col.findOne({ tokenHash: mongoEq(tokenHash) })
          ) as SuperAdminPasswordResetToken | null;
          if (!rec) return null;
          const superAdmin = stripMongoId(
            await saCol.findOne({ id: mongoEq(rec.superAdminId) })
          ) as SuperAdminUser | null;
          return superAdmin ? { ...rec, superAdmin } : null;
        }
      );
    },

    async markUsed(id: string): Promise<void> {
      const usedAt = new Date();
      let handledByPg = false;
      if (shouldTryPostgres()) {
        try {
          const res = await withTimeout(
            prisma.superAdminPasswordResetToken.updateMany({ where: { id }, data: { usedAt } }),
            writeTimeoutMs,
            'Postgres superAdminPasswordReset.markUsed'
          );
          handledByPg = res.count > 0;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'superAdminPasswordReset.markUsed');
        }
      }
      const col = await getMongoCollection<SuperAdminPasswordResetToken>(
        'superadmin_password_reset_tokens'
      );
      if (col) await col.updateOne({ id: mongoEq(id) }, { $set: { usedAt } });
      if (!handledByPg) {
        recordPendingSync('superadmin_password_reset_tokens', id, 'upsert', { usedAt });
      }
    },
  },

  mfaEnrollments: {
    async findByUserId(userId: string): Promise<MfaEnrollment | null> {
      return readWithFailover(
        'mfaEnrollments.findByUserId',
        'mfa_enrollments',
        () => prisma.mfaEnrollment.findUnique({ where: { userId } }),
        async () => {
          const col = await getMongoCollection<MfaEnrollment>('mfa_enrollments');
          if (!col) return null;
          return stripMongoId(await col.findOne({ userId: mongoEq(userId) })) as MfaEnrollment | null;
        }
      );
    },

    async upsert(enrollment: MfaEnrollment): Promise<MfaEnrollment> {
      return writeEntityWithFailover({
        context: 'mfaEnrollments.upsert',
        collection: 'mfa_enrollments',
        recordKey: enrollment.userId,
        uniqueField: 'userId',
        doc: enrollment,
        allowFkSkip: true,
        parentPendingKeys: [`users:${enrollment.userId}`],
        pgWrite: () =>
          prisma.mfaEnrollment.upsert({
            where: { userId: enrollment.userId },
            create: enrollment,
            update: {
              totpEnabled: enrollment.totpEnabled,
              secretEncrypted: enrollment.secretEncrypted,
              pendingSecretEncrypted: enrollment.pendingSecretEncrypted,
              recoveryCodeHashes: enrollment.recoveryCodeHashes,
              verifiedAt: enrollment.verifiedAt,
              lastUsedStep: enrollment.lastUsedStep,
              version: enrollment.version,
            },
          }),
      });
    },
  },

  organizations: {
    async findById(id: string): Promise<Organization | null> {
      return readWithFailover(
        'organizations.findById',
        'organizations',
        () => prisma.organization.findUnique({ where: { id } }),
        async () => {
          const col = await getMongoCollection<Organization>('organizations');
          if (!col) return null;
          return stripMongoId(await col.findOne({ id: mongoEq(id) })) as Organization | null;
        },
        { cacheKey: `id:${id}` }
      );
    },

    async findBySlug(slug: string): Promise<Organization | null> {
      const normalized = slug.toLowerCase().trim();
      return readWithFailover(
        'organizations.findBySlug',
        'organizations',
        () => prisma.organization.findUnique({ where: { slug: normalized } }),
        async () => {
          const col = await getMongoCollection<Organization>('organizations');
          if (!col) return null;
          return stripMongoId(await col.findOne({ slug: mongoEq(normalized) })) as Organization | null;
        },
        { cacheKey: `slug:${normalized}` }
      );
    },

    async listAll(): Promise<Organization[]> {
      const rows = await readWithFailover(
        'organizations.listAll',
        'organizations',
        () => prisma.organization.findMany({ orderBy: { createdAt: 'desc' } }),
        async () => {
          const col = await getMongoCollection<Organization>('organizations');
          if (!col) return [];
          const docs = await col.find({}).sort({ createdAt: -1 }).toArray();
          return docs.map((d) => stripMongoId(d) as Organization);
        },
        { cacheKey: 'all' }
      );
      return rows ?? [];
    },

    async upsert(org: Organization): Promise<Organization> {
      return writeEntityWithFailover({
        context: 'organizations.upsert',
        collection: 'organizations',
        recordKey: org.id,
        uniqueField: 'id',
        doc: org,
        mongoFilter: { slug: org.slug },
        allowFkSkip: true,
        parentPendingKeys: [org.applicationId ? `applications:${org.applicationId}` : null],
        pgWrite: () =>
          prisma.organization.upsert({
            where: { slug: org.slug },
            create: org,
            update: {
              name: org.name,
              applicationId: org.applicationId,
              logoUrl: org.logoUrl,
              primaryColor: org.primaryColor,
              loginTitle: org.loginTitle,
              requireMfa: org.requireMfa,
              isActive: org.isActive,
              version: org.version,
            },
          }),
      });
    },
  },

  memberships: {
    async findByUserAndOrg(userId: string, organizationId: string): Promise<Membership | null> {
      return readWithFailover(
        'memberships.findByUserAndOrg',
        'memberships',
        () => prisma.membership.findUnique({ where: { userId_organizationId: { userId, organizationId } } }),
        async () => {
          const col = await getMongoCollection<Membership>('memberships');
          if (!col) return null;
          return stripMongoId(
            await col.findOne({ userId: mongoEq(userId), organizationId: mongoEq(organizationId) })
          ) as Membership | null;
        },
        { cacheKey: `uo:${userId}:${organizationId}` }
      );
    },

    async upsert(membership: Membership): Promise<Membership> {
      return writeEntityWithFailover({
        context: 'memberships.upsert',
        collection: 'memberships',
        recordKey: membership.id,
        uniqueField: 'id',
        doc: membership,
        allowFkSkip: true,
        parentPendingKeys: [`users:${membership.userId}`, `organizations:${membership.organizationId}`],
        mongoFilter: { userId: membership.userId, organizationId: membership.organizationId },
        pgWrite: () =>
          prisma.membership.upsert({
            where: { userId_organizationId: { userId: membership.userId, organizationId: membership.organizationId } },
            create: membership,
            update: {
              role: membership.role,
              permissions: membership.permissions,
              department: membership.department,
              allowedServices: membership.allowedServices,
              version: membership.version,
            },
          }),
      });
    },

    async remove(id: string): Promise<void> {
      ReadCache.invalidateRelated('memberships');
      let handledByPg = false;
      if (shouldTryPostgres()) {
        try {
          await withTimeout(prisma.membership.deleteMany({ where: { id } }), writeTimeoutMs, 'Postgres memberships.remove');
          handledByPg = true;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'memberships.remove');
        }
      }
      const col = await getMongoCollection<Membership>('memberships');
      if (col) await col.deleteMany({ id: mongoEq(id) });
      if (!handledByPg) recordPendingSync('memberships', id, 'delete');
    },

    async listForUser(userId: string): Promise<Array<Membership & { organization: Organization }>> {
      const rows = await readWithFailover(
        'memberships.listForUser',
        'memberships',
        () => prisma.membership.findMany({ where: { userId }, include: { organization: true }, orderBy: { createdAt: 'desc' } }),
        async () => {
          const memCol = await getMongoCollection<Membership>('memberships');
          const orgCol = await getMongoCollection<Organization>('organizations');
          if (!memCol || !orgCol) return [];
          const mems = await memCol.find({ userId: mongoEq(userId) }).sort({ createdAt: -1 }).toArray();
          const orgIds = mems.map((m) => m.organizationId);
          const orgs = orgIds.length > 0 ? await orgCol.find({ id: mongoIn(orgIds) }).toArray() : [];
          const orgMap = new Map(orgs.map((o) => [o.id, stripMongoId(o) as Organization]));
          return mems
            .map((m) => {
              const org = orgMap.get(m.organizationId);
              return org ? { ...(stripMongoId(m) as Membership), organization: org } : null;
            })
            .filter((item): item is Membership & { organization: Organization } => item !== null);
        },
        { cacheKey: `forUser:${userId}` }
      );
      return rows ?? [];
    },

    async listByOrganization(
      organizationId: string
    ): Promise<Array<Membership & { user: Pick<User, 'id' | 'email' | 'username' | 'firstName' | 'lastName' | 'status' | 'role'> }>> {
      const rows = await readWithFailover(
        'memberships.listByOrganization',
        'memberships',
        () =>
          prisma.membership.findMany({
            where: { organizationId },
            include: {
              user: { select: { id: true, email: true, username: true, firstName: true, lastName: true, status: true, role: true } },
            },
            orderBy: { createdAt: 'asc' },
          }),
        async () => {
          const memCol = await getMongoCollection<Membership>('memberships');
          const userCol = await getMongoCollection<User>('users');
          if (!memCol || !userCol) return [];
          const mems = await memCol.find({ organizationId: mongoEq(organizationId) }).sort({ createdAt: 1 }).toArray();
          const userIds = mems.map((m) => m.userId);
          const users = userIds.length > 0 ? await userCol.find({ id: mongoIn(userIds) }).toArray() : [];
          const userMap = new Map(users.map((u) => [u.id, stripMongoId(u) as User]));
          return mems
            .map((m) => {
              const u = userMap.get(m.userId);
              if (!u) return null;
              return {
                ...(stripMongoId(m) as Membership),
                user: { id: u.id, email: u.email, username: u.username ?? null, firstName: u.firstName, lastName: u.lastName, status: u.status, role: u.role },
              };
            })
            .filter((x): x is any => x !== null);
        },
        { cacheKey: `byOrg:${organizationId}` }
      );
      return rows ?? [];
    },
  },

  invitations: {
    async listByOrganization(organizationId: string): Promise<OrganizationInvitation[]> {
      const rows = await readWithFailover(
        'invitations.listByOrg',
        'organization_invitations',
        () => prisma.organizationInvitation.findMany({ where: { organizationId }, orderBy: { createdAt: 'desc' } }),
        async () => {
          const col = await getMongoCollection<OrganizationInvitation>('organization_invitations');
          if (!col) return [];
          const docs = await col.find({ organizationId: mongoEq(organizationId) }).sort({ createdAt: -1 }).toArray();
          return docs.map((d) => stripMongoId(d) as OrganizationInvitation);
        }
      );
      return rows ?? [];
    },

    async findByTokenHash(tokenHash: string): Promise<OrganizationInvitation | null> {
      return readWithFailover(
        'invitations.findByTokenHash',
        'organization_invitations',
        () => prisma.organizationInvitation.findUnique({ where: { tokenHash } }),
        async () => {
          const col = await getMongoCollection<OrganizationInvitation>('organization_invitations');
          if (!col) return null;
          return stripMongoId(await col.findOne({ tokenHash: mongoEq(tokenHash) })) as OrganizationInvitation | null;
        }
      );
    },

    async upsert(inv: OrganizationInvitation): Promise<OrganizationInvitation> {
      return writeEntityWithFailover({
        context: 'invitations.upsert',
        collection: 'organization_invitations',
        recordKey: inv.id,
        doc: inv,
        allowFkSkip: true,
        parentPendingKeys: [`organizations:${inv.organizationId}`, `users:${inv.invitedByUserId}`],
        pgWrite: () =>
          prisma.organizationInvitation.upsert({
            where: { id: inv.id },
            create: inv,
            update: {
              role: inv.role,
              department: inv.department,
              allowedServices: inv.allowedServices,
              status: inv.status,
              acceptedAt: inv.acceptedAt,
            },
          }),
      });
    },
  },

  applications: {
    async findById(id: string): Promise<Application | null> {
      return readWithFailover(
        'applications.findById',
        'applications',
        () => prisma.application.findUnique({ where: { id } }),
        async () => {
          const col = await getMongoCollection<Application>('applications');
          if (!col) return null;
          return stripMongoId(await col.findOne({ id: mongoEq(id) })) as Application | null;
        },
        { cacheKey: `id:${id}` }
      );
    },

    async findBySlug(slug: string): Promise<Application | null> {
      return readWithFailover(
        'applications.findBySlug',
        'applications',
        () => prisma.application.findUnique({ where: { slug: slug.toLowerCase() } }),
        async () => {
          const col = await getMongoCollection<Application>('applications');
          if (!col) return null;
          return stripMongoId(await col.findOne({ slug: mongoEq(slug.toLowerCase()) })) as Application | null;
        },
        { cacheKey: `slug:${slug.toLowerCase()}` }
      );
    },

    async listByOwner(ownerUserId: string): Promise<Application[]> {
      const rows = await readWithFailover(
        'applications.listByOwner',
        'applications',
        () => prisma.application.findMany({ where: { ownerUserId }, orderBy: { updatedAt: 'desc' } }),
        async () => {
          const col = await getMongoCollection<Application>('applications');
          if (!col) return [];
          const docs = await col.find({ ownerUserId: mongoEq(ownerUserId) }).sort({ updatedAt: -1 }).toArray();
          return docs.map((d) => stripMongoId(d) as Application);
        },
        { cacheKey: `owner:${ownerUserId}` }
      );
      return rows ?? [];
    },

    async listAll(): Promise<Application[]> {
      const rows = await readWithFailover(
        'applications.listAll',
        'applications',
        () => prisma.application.findMany({ orderBy: { updatedAt: 'desc' } }),
        async () => {
          const col = await getMongoCollection<Application>('applications');
          if (!col) return [];
          const docs = await col.find({}).sort({ updatedAt: -1 }).toArray();
          return docs.map((d) => stripMongoId(d) as Application);
        },
        { cacheKey: 'all' }
      );
      return rows ?? [];
    },

    async upsert(app: Application): Promise<Application> {
      return writeEntityWithFailover({
        context: 'applications.upsert',
        collection: 'applications',
        recordKey: app.id,
        doc: app,
        allowFkSkip: true,
        parentPendingKeys: [`users:${app.ownerUserId}`],
        pgWrite: () =>
          prisma.application.upsert({
            where: { id: app.id },
            create: app,
            update: {
              name: app.name,
              slug: app.slug,
              applicationType: app.applicationType,
              logoUrl: app.logoUrl,
              isActive: app.isActive,
              version: app.version,
            },
          }),
      });
    },

    async deleteById(id: string): Promise<void> {
      ReadCache.invalidateRelated('applications');
      let handledByPg = false;
      if (shouldTryPostgres()) {
        try {
          await withTimeout(prisma.application.deleteMany({ where: { id } }), writeTimeoutMs, 'Postgres applications.delete');
          handledByPg = true;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'applications.delete');
        }
      }
      const col = await getMongoCollection<Application>('applications');
      if (col) await col.deleteMany({ id: mongoEq(id) });
      const ssoCol = await getMongoCollection<ApplicationSsoConnection>('application_sso_connections');
      if (ssoCol) await ssoCol.deleteMany({ applicationId: mongoEq(id) });
      const wlCol = await getMongoCollection<ApplicationWaitlistEntry>('application_waitlist_entries');
      if (wlCol) await wlCol.deleteMany({ applicationId: mongoEq(id) });
      if (!handledByPg) recordPendingSync('applications', id, 'delete');
    },
  },

  applicationEnvironments: {
    async listByApplication(applicationId: string): Promise<ApplicationEnvironment[]> {
      const rows = await readWithFailover(
        'appEnvs.list',
        'application_environments',
        () => prisma.applicationEnvironment.findMany({ where: { applicationId }, orderBy: { createdAt: 'asc' } }),
        async () => {
          const col = await getMongoCollection<ApplicationEnvironment>('application_environments');
          if (!col) return [];
          const docs = await col.find({ applicationId: mongoEq(applicationId) }).sort({ createdAt: 1 }).toArray();
          return docs.map((d) => stripMongoId(d) as ApplicationEnvironment);
        },
        { cacheKey: `app:${applicationId}` }
      );
      return rows ?? [];
    },

    async upsert(envDoc: ApplicationEnvironment): Promise<ApplicationEnvironment> {
      return writeEntityWithFailover({
        context: 'appEnvs.upsert',
        collection: 'application_environments',
        recordKey: envDoc.id,
        doc: envDoc,
        allowFkSkip: true,
        parentPendingKeys: [`applications:${envDoc.applicationId}`],
        pgWrite: () =>
          prisma.applicationEnvironment.upsert({
            where: { id: envDoc.id },
            create: envDoc,
            update: { domain: envDoc.domain, isActive: envDoc.isActive },
          }),
      });
    },
  },

  authConfigs: {
    async findByApplicationId(applicationId: string): Promise<ApplicationAuthenticationConfig | null> {
      return readWithFailover(
        'authConfigs.findByApp',
        'application_authentication_configs',
        () => prisma.applicationAuthenticationConfig.findUnique({ where: { applicationId } }),
        async () => {
          const col = await getMongoCollection<ApplicationAuthenticationConfig>('application_authentication_configs');
          if (!col) return null;
          return stripMongoId(await col.findOne({ applicationId: mongoEq(applicationId) })) as ApplicationAuthenticationConfig | null;
        },
        { cacheKey: `app:${applicationId}` }
      );
    },

    async upsert(cfg: ApplicationAuthenticationConfig): Promise<ApplicationAuthenticationConfig> {
      return writeEntityWithFailover({
        context: 'authConfigs.upsert',
        collection: 'application_authentication_configs',
        recordKey: cfg.applicationId,
        uniqueField: 'applicationId',
        doc: cfg,
        allowFkSkip: true,
        parentPendingKeys: [`applications:${cfg.applicationId}`],
        pgWrite: () =>
          prisma.applicationAuthenticationConfig.upsert({
            where: { applicationId: cfg.applicationId },
            create: cfg,
            update: {
              identifiersEmail: cfg.identifiersEmail,
              identifiersUsername: cfg.identifiersUsername,
              methodPassword: cfg.methodPassword,
              methodEmailOtp: cfg.methodEmailOtp,
              methodAuthenticator: cfg.methodAuthenticator,
              methodGoogle: cfg.methodGoogle,
              mfaEnabled: cfg.mfaEnabled,
              mfaRequired: cfg.mfaRequired,
              accessMode: cfg.accessMode,
              allowlistEnabled: cfg.allowlistEnabled,
              allowlistIdentifiers: cfg.allowlistIdentifiers,
              version: cfg.version,
            },
          }),
      });
    },
  },

  brandings: {
    async findByApplicationId(applicationId: string): Promise<ApplicationBranding | null> {
      return readWithFailover(
        'brandings.findByApp',
        'application_brandings',
        () => prisma.applicationBranding.findUnique({ where: { applicationId } }),
        async () => {
          const col = await getMongoCollection<ApplicationBranding>('application_brandings');
          if (!col) return null;
          return stripMongoId(await col.findOne({ applicationId: mongoEq(applicationId) })) as ApplicationBranding | null;
        },
        { cacheKey: `app:${applicationId}` }
      );
    },

    async findByOrganizationId(organizationId: string): Promise<ApplicationBranding | null> {
      return readWithFailover(
        'brandings.findByOrg',
        'application_brandings',
        () => prisma.applicationBranding.findUnique({ where: { organizationId } }),
        async () => {
          const col = await getMongoCollection<ApplicationBranding>('application_brandings');
          if (!col) return null;
          return stripMongoId(await col.findOne({ organizationId: mongoEq(organizationId) })) as ApplicationBranding | null;
        },
        { cacheKey: `org:${organizationId}` }
      );
    },

    async upsert(branding: ApplicationBranding): Promise<ApplicationBranding> {
      return writeEntityWithFailover({
        context: 'brandings.upsert',
        collection: 'application_brandings',
        recordKey: branding.id,
        doc: branding,
        allowFkSkip: true,
        parentPendingKeys: [
          branding.applicationId ? `applications:${branding.applicationId}` : null,
          branding.organizationId ? `organizations:${branding.organizationId}` : null,
        ],
        pgWrite: () =>
          prisma.applicationBranding.upsert({
            where: { id: branding.id },
            create: branding as any,
            update: {
              appName: branding.appName,
              orgName: branding.orgName,
              logoUrl: branding.logoUrl,
              faviconUrl: branding.faviconUrl,
              primaryColor: branding.primaryColor,
              buttonColor: branding.buttonColor,
              cardTitle: branding.cardTitle,
              cardSubtitle: branding.cardSubtitle,
              backgroundColor: branding.backgroundColor,
              borderRadius: branding.borderRadius,
              enabledMethods: branding.enabledMethods as any,
              allowSignup: branding.allowSignup,
              allowForgotPassword: branding.allowForgotPassword,
              version: branding.version,
            },
          }),
      });
    },
  },

  ssoConnections: {
    async listByApplication(applicationId: string): Promise<ApplicationSsoConnection[]> {
      const rows = await readWithFailover(
        'ssoConnections.listByApp',
        'application_sso_connections',
        () =>
          prisma.applicationSsoConnection.findMany({
            where: { applicationId },
            orderBy: { provider: 'asc' },
          }),
        async () => {
          const col = await getMongoCollection<ApplicationSsoConnection>('application_sso_connections');
          if (!col) return [];
          const docs = await col.find({ applicationId: mongoEq(applicationId) }).sort({ provider: 1 }).toArray();
          return docs.map((d) => stripMongoId(d) as ApplicationSsoConnection);
        },
        { cacheKey: `app:${applicationId}` }
      );
      return rows ?? [];
    },

    async findByApplicationAndProvider(
      applicationId: string,
      provider: string
    ): Promise<ApplicationSsoConnection | null> {
      const normalized = provider.toLowerCase().trim();
      return readWithFailover(
        'ssoConnections.findOne',
        'application_sso_connections',
        () =>
          prisma.applicationSsoConnection.findUnique({
            where: { applicationId_provider: { applicationId, provider: normalized } },
          }),
        async () => {
          const col = await getMongoCollection<ApplicationSsoConnection>('application_sso_connections');
          if (!col) return null;
          return stripMongoId(
            await col.findOne({ applicationId: mongoEq(applicationId), provider: mongoEq(normalized) })
          ) as ApplicationSsoConnection | null;
        },
        { cacheKey: `app:${applicationId}:${normalized}` }
      );
    },

    async upsert(conn: ApplicationSsoConnection): Promise<ApplicationSsoConnection> {
      return writeEntityWithFailover({
        context: 'ssoConnections.upsert',
        collection: 'application_sso_connections',
        recordKey: conn.id,
        doc: conn,
        allowFkSkip: true,
        parentPendingKeys: [`applications:${conn.applicationId}`],
        pgWrite: () =>
          prisma.applicationSsoConnection.upsert({
            where: {
              applicationId_provider: {
                applicationId: conn.applicationId,
                provider: conn.provider,
              },
            },
            create: conn,
            update: {
              type: conn.type,
              enabled: conn.enabled,
              useCustomCredentials: conn.useCustomCredentials,
              customClientId: conn.customClientId,
              customClientSecretEncrypted: conn.customClientSecretEncrypted,
              customClientSecretMask: conn.customClientSecretMask,
              customAppName: conn.customAppName,
              allowedDomains: conn.allowedDomains,
              scopes: conn.scopes,
              alwaysSelectAccount: conn.alwaysSelectAccount,
              linkEmailToExisting: conn.linkEmailToExisting,
              version: conn.version,
            },
          }),
      });
    },
  },

  waitlistEntries: {
    async listByApplication(applicationId: string): Promise<ApplicationWaitlistEntry[]> {
      const rows = await readWithFailover(
        'waitlistEntries.listByApp',
        'application_waitlist_entries',
        () =>
          prisma.applicationWaitlistEntry.findMany({
            where: { applicationId },
            orderBy: { createdAt: 'desc' },
          }),
        async () => {
          const col = await getMongoCollection<ApplicationWaitlistEntry>('application_waitlist_entries');
          if (!col) return [];
          const docs = await col.find({ applicationId: mongoEq(applicationId) }).sort({ createdAt: -1 }).toArray();
          return docs.map((d) => stripMongoId(d) as ApplicationWaitlistEntry);
        },
        { cacheKey: `app:${applicationId}` }
      );
      return rows ?? [];
    },

    async findByApplicationAndEmail(
      applicationId: string,
      email: string
    ): Promise<ApplicationWaitlistEntry | null> {
      const normalized = email.toLowerCase().trim();
      return readWithFailover(
        'waitlistEntries.findOne',
        'application_waitlist_entries',
        () =>
          prisma.applicationWaitlistEntry.findUnique({
            where: { applicationId_email: { applicationId, email: normalized } },
          }),
        async () => {
          const col = await getMongoCollection<ApplicationWaitlistEntry>('application_waitlist_entries');
          if (!col) return null;
          return stripMongoId(
            await col.findOne({ applicationId: mongoEq(applicationId), email: mongoEq(normalized) })
          ) as ApplicationWaitlistEntry | null;
        },
        { cacheKey: `app:${applicationId}:${normalized}` }
      );
    },

    async upsert(entry: ApplicationWaitlistEntry): Promise<ApplicationWaitlistEntry> {
      return writeEntityWithFailover({
        context: 'waitlistEntries.upsert',
        collection: 'application_waitlist_entries',
        recordKey: entry.id,
        doc: entry,
        allowFkSkip: true,
        parentPendingKeys: [`applications:${entry.applicationId}`],
        pgWrite: () =>
          prisma.applicationWaitlistEntry.upsert({
            where: {
              applicationId_email: {
                applicationId: entry.applicationId,
                email: entry.email,
              },
            },
            create: entry,
            update: {
              firstName: entry.firstName,
              lastName: entry.lastName,
              status: entry.status,
              version: entry.version,
            },
          }),
      });
    },

    async deleteById(id: string): Promise<void> {
      ReadCache.invalidateRelated('application_waitlist_entries');
      let handledByPg = false;
      if (shouldTryPostgres()) {
        try {
          await withTimeout(
            prisma.applicationWaitlistEntry.deleteMany({ where: { id } }),
            writeTimeoutMs,
            'Postgres waitlistEntries.delete'
          );
          handledByPg = true;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'waitlistEntries.delete');
        }
      }
      const col = await getMongoCollection<ApplicationWaitlistEntry>('application_waitlist_entries');
      if (col) await col.deleteMany({ id: mongoEq(id) });
      if (!handledByPg) recordPendingSync('application_waitlist_entries', id, 'delete');
    },
  },

  services: {
    async findByClientId(oauthClientId: string): Promise<Service | null> {
      return readWithFailover(
        'services.findByClient',
        'services',
        () => prisma.service.findUnique({ where: { oauthClientId } }),
        async () => {
          const col = await getMongoCollection<Service>('services');
          if (!col) return null;
          return stripMongoId(await col.findOne({ oauthClientId: mongoEq(oauthClientId) })) as Service | null;
        },
        { cacheKey: `client:${oauthClientId}` }
      );
    },

    async findByAppname(appname: string): Promise<Service | null> {
      return readWithFailover(
        'services.findByAppname',
        'services',
        () => prisma.service.findUnique({ where: { appname } }),
        async () => {
          const col = await getMongoCollection<Service>('services');
          if (!col) return null;
          return stripMongoId(await col.findOne({ appname: mongoEq(appname) })) as Service | null;
        },
        { cacheKey: `appname:${appname}` }
      );
    },

    async listByOrganization(organizationId: string): Promise<Service[]> {
      const rows = await readWithFailover(
        'services.listByOrg',
        'services',
        () => prisma.service.findMany({ where: { organizationId }, orderBy: { createdAt: 'asc' } }),
        async () => {
          const col = await getMongoCollection<Service>('services');
          if (!col) return [];
          const docs = await col.find({ organizationId: mongoEq(organizationId) }).sort({ createdAt: 1 }).toArray();
          return docs.map((d) => stripMongoId(d) as Service);
        },
        { cacheKey: `org:${organizationId}` }
      );
      return rows ?? [];
    },

    async upsert(svc: Service): Promise<Service> {
      return writeEntityWithFailover({
        context: 'services.upsert',
        collection: 'services',
        recordKey: svc.id,
        doc: svc,
        allowFkSkip: true,
        parentPendingKeys: [
          `organizations:${svc.organizationId}`,
          svc.applicationId ? `applications:${svc.applicationId}` : null,
          `oauth_clients:${svc.oauthClientId}`,
        ],
        pgWrite: () =>
          prisma.service.upsert({
            where: { id: svc.id },
            create: svc,
            update: {
              name: svc.name,
              appUrl: svc.appUrl,
              logoutUrl: svc.logoutUrl,
              logoUrl: svc.logoUrl,
              accessPolicy: svc.accessPolicy,
              isActive: svc.isActive,
              version: svc.version,
            },
          }),
      });
    },
  },

  serviceAccesses: {
    async findByServiceAndUser(serviceId: string, userId: string): Promise<ServiceAccess | null> {
      return readWithFailover(
        'serviceAccesses.find',
        'service_accesses',
        () => prisma.serviceAccess.findUnique({ where: { serviceId_userId: { serviceId, userId } } }),
        async () => {
          const col = await getMongoCollection<ServiceAccess>('service_accesses');
          if (!col) return null;
          return stripMongoId(await col.findOne({ serviceId: mongoEq(serviceId), userId: mongoEq(userId) })) as ServiceAccess | null;
        },
        { cacheKey: `su:${serviceId}:${userId}` }
      );
    },

    async findByServiceAndAppUser(serviceId: string, appUserId: string): Promise<ServiceAccess | null> {
      return readWithFailover(
        'serviceAccesses.findAppUser',
        'service_accesses',
        () => prisma.serviceAccess.findUnique({ where: { serviceId_appUserId: { serviceId, appUserId } } }),
        async () => {
          const col = await getMongoCollection<ServiceAccess>('service_accesses');
          if (!col) return null;
          return stripMongoId(
            await col.findOne({ serviceId: mongoEq(serviceId), appUserId: mongoEq(appUserId) })
          ) as ServiceAccess | null;
        },
        { cacheKey: `sau:${serviceId}:${appUserId}` }
      );
    },

    async listByServiceIds(serviceIds: string[]): Promise<ServiceAccess[]> {
      if (serviceIds.length === 0) return [];
      const key = `ids:${[...serviceIds].sort().join(',')}`;
      const rows = await readWithFailover(
        'serviceAccesses.list',
        'service_accesses',
        () => prisma.serviceAccess.findMany({ where: { serviceId: { in: serviceIds } } }),
        async () => {
          const col = await getMongoCollection<ServiceAccess>('service_accesses');
          if (!col) return [];
          const docs = await col.find({ serviceId: mongoIn(serviceIds) }).toArray();
          return docs.map((d) => stripMongoId(d) as ServiceAccess);
        },
        { cacheKey: key }
      );
      return rows ?? [];
    },

    async upsert(
      rawAccess: Omit<ServiceAccess, 'userId' | 'appUserId'> & {
        userId?: string | null;
        appUserId?: string | null;
      }
    ): Promise<ServiceAccess> {
      const access: ServiceAccess = {
        ...rawAccess,
        userId: rawAccess.appUserId ? null : rawAccess.userId ?? null,
        appUserId: rawAccess.appUserId ?? null,
      };
      const isAppUser = Boolean(access.appUserId);
      const actorKey = access.appUserId || access.userId || access.id;
      return writeEntityWithFailover({
        context: 'serviceAccesses.upsert',
        collection: 'service_accesses',
        recordKey: `${access.serviceId}:${isAppUser ? 'app:' : ''}${actorKey}`,
        doc: access,
        allowFkSkip: true,
        parentPendingKeys: [
          `services:${access.serviceId}`,
          access.appUserId ? `app_service_users:${access.appUserId}` : access.userId ? `users:${access.userId}` : null,
        ],
        mongoFilter: isAppUser
          ? { serviceId: access.serviceId, appUserId: access.appUserId }
          : { serviceId: access.serviceId, userId: access.userId },
        pgWrite: () =>
          isAppUser
            ? prisma.serviceAccess.upsert({
                where: {
                  serviceId_appUserId: { serviceId: access.serviceId, appUserId: access.appUserId! },
                },
                create: access,
                update: {
                  granted: access.granted,
                  revokedAt: access.revokedAt,
                  membershipId: access.membershipId,
                  grantedByUserId: access.grantedByUserId,
                  version: access.version,
                },
              })
            : prisma.serviceAccess.upsert({
                where: { serviceId_userId: { serviceId: access.serviceId, userId: access.userId! } },
                create: access,
                update: {
                  granted: access.granted,
                  revokedAt: access.revokedAt,
                  membershipId: access.membershipId,
                  grantedByUserId: access.grantedByUserId,
                  version: access.version,
                },
              }),
      });
    },
  },

  credentials: {
    async findBySecretHash(secretHash: string): Promise<ApplicationCredential | null> {
      return readWithFailover(
        'credentials.findByHash',
        'application_credentials',
        () => prisma.applicationCredential.findUnique({ where: { secretHash } }),
        async () => {
          const col = await getMongoCollection<ApplicationCredential>('application_credentials');
          if (!col) return null;
          return stripMongoId(await col.findOne({ secretHash: mongoEq(secretHash) })) as ApplicationCredential | null;
        },
        { cacheKey: `hash:${secretHash}` }
      );
    },

    async listByClientIds(clientIds: string[]): Promise<ApplicationCredential[]> {
      if (clientIds.length === 0) return [];
      const key = `clients:${[...clientIds].sort().join(',')}`;
      const rows = await readWithFailover(
        'credentials.listByClients',
        'application_credentials',
        () => prisma.applicationCredential.findMany({ where: { clientId: { in: clientIds } }, orderBy: { createdAt: 'desc' } }),
        async () => {
          const col = await getMongoCollection<ApplicationCredential>('application_credentials');
          if (!col) return [];
          const docs = await col.find({ clientId: mongoIn(clientIds) }).sort({ createdAt: -1 }).toArray();
          return docs.map((d) => stripMongoId(d) as ApplicationCredential);
        },
        { cacheKey: key }
      );
      return rows ?? [];
    },

    async upsert(cred: ApplicationCredential): Promise<ApplicationCredential> {
      return writeEntityWithFailover({
        context: 'credentials.upsert',
        collection: 'application_credentials',
        recordKey: cred.id,
        doc: cred,
        allowFkSkip: true,
        parentPendingKeys: [
          `oauth_clients:${cred.clientId}`,
          `application_environments:${cred.environmentId}`,
        ],
        pgWrite: () =>
          prisma.applicationCredential.upsert({
            where: { id: cred.id },
            create: cred,
            update: {
              isActive: cred.isActive,
              lastUsedAt: cred.lastUsedAt,
              rotatedAt: cred.rotatedAt,
              revokedAt: cred.revokedAt,
            },
          }),
      });
    },
  },

  oauthClients: {
    async findByClientId(clientId: string): Promise<OAuthClient | null> {
      return readWithFailover(
        'oauthClients.findByClientId',
        'oauth_clients',
        () => prisma.oAuthClient.findUnique({ where: { clientId } }),
        async () => {
          const col = await getMongoCollection<OAuthClient>('oauth_clients');
          if (!col) return null;
          return stripMongoId(await col.findOne({ clientId: mongoEq(clientId) })) as OAuthClient | null;
        },
        { cacheKey: `cid:${clientId}` }
      );
    },

    async findByClientIdOrAppname(identifier: string): Promise<OAuthClient | null> {
      const trimmed = identifier.trim();
      if (!trimmed) return null;
      return readWithFailover(
        'oauthClients.findByIdOrAppname',
        'oauth_clients',
        () =>
          prisma.oAuthClient.findFirst({
            where: { OR: [{ clientId: trimmed }, { appname: trimmed }] },
          }),
        async () => {
          const col = await getMongoCollection<OAuthClient>('oauth_clients');
          if (!col) return null;
          return stripMongoId(
            await col.findOne({ $or: [{ clientId: mongoEq(trimmed) }, { appname: mongoEq(trimmed) }] })
          ) as OAuthClient | null;
        },
        { cacheKey: `idOrApp:${trimmed}` }
      );
    },

    async findByOrganizationId(organizationId: string): Promise<OAuthClient[]> {
      const rows = await readWithFailover(
        'oauthClients.findByOrganizationId',
        'oauth_clients',
        () => prisma.oAuthClient.findMany({ where: { organizationId }, orderBy: { createdAt: 'asc' } }),
        async () => {
          const col = await getMongoCollection<OAuthClient>('oauth_clients');
          if (!col) return [];
          const docs = await col.find({ organizationId: mongoEq(organizationId) }).sort({ createdAt: 1 }).toArray();
          return docs.map((d) => stripMongoId(d) as OAuthClient);
        },
        { cacheKey: `org:${organizationId}` }
      );
      return rows ?? [];
    },

    async findByApplicationId(applicationId: string): Promise<OAuthClient[]> {
      const rows = await readWithFailover(
        'oauthClients.findByAppId',
        'oauth_clients',
        () => prisma.oAuthClient.findMany({ where: { applicationId }, orderBy: { createdAt: 'asc' } }),
        async () => {
          const col = await getMongoCollection<OAuthClient>('oauth_clients');
          if (!col) return [];
          const docs = await col.find({ applicationId: mongoEq(applicationId) }).sort({ createdAt: 1 }).toArray();
          return docs.map((d) => stripMongoId(d) as OAuthClient);
        },
        { cacheKey: `app:${applicationId}` }
      );
      return rows ?? [];
    },

    async findByOwnerUserId(ownerUserId: string): Promise<OAuthClient[]> {
      const rows = await readWithFailover(
        'oauthClients.findByOwnerUserId',
        'oauth_clients',
        () => prisma.oAuthClient.findMany({ where: { ownerUserId, organizationId: null }, orderBy: { createdAt: 'desc' } }),
        async () => {
          const col = await getMongoCollection<OAuthClient>('oauth_clients');
          if (!col) return [];
          const docs = await col.find({ ownerUserId: mongoEq(ownerUserId), organizationId: null }).sort({ createdAt: -1 }).toArray();
          return docs.map((d) => stripMongoId(d) as OAuthClient);
        },
        { cacheKey: `owner:${ownerUserId}` }
      );
      return rows ?? [];
    },

    async listAll(): Promise<OAuthClient[]> {
      const rows = await readWithFailover(
        'oauthClients.listAll',
        'oauth_clients',
        () => prisma.oAuthClient.findMany({ orderBy: { createdAt: 'desc' } }),
        async () => {
          const col = await getMongoCollection<OAuthClient>('oauth_clients');
          if (!col) return [];
          const docs = await col.find({}).sort({ createdAt: -1 }).toArray();
          return docs.map((d) => stripMongoId(d) as OAuthClient);
        },
        { cacheKey: 'all' }
      );
      return rows ?? [];
    },

    async upsert(client: OAuthClient): Promise<OAuthClient> {
      return writeEntityWithFailover({
        context: 'oauthClients.upsert',
        collection: 'oauth_clients',
        recordKey: client.clientId,
        uniqueField: 'clientId',
        doc: client,
        allowFkSkip: true,
        parentPendingKeys: [
          client.organizationId ? `organizations:${client.organizationId}` : null,
          client.applicationId ? `applications:${client.applicationId}` : null,
          client.environmentId ? `application_environments:${client.environmentId}` : null,
          client.ownerUserId ? `users:${client.ownerUserId}` : null,
        ],
        pgWrite: () =>
          prisma.oAuthClient.upsert({
            where: { clientId: client.clientId },
            create: client,
            update: {
              name: client.name,
              appname: client.appname,
              clientType: client.clientType,
              clientSecretHash: client.clientSecretHash,
              redirectUris: client.redirectUris,
              logoutUris: client.logoutUris,
              allowedScopes: client.allowedScopes,
              isActive: client.isActive,
              isFirstParty: client.isFirstParty,
              organizationId: client.organizationId,
              applicationId: client.applicationId,
              environmentId: client.environmentId,
              ownerUserId: client.ownerUserId,
              version: client.version,
            },
          }),
      });
    },
  },

  oauthConsents: {
    async findByUserAndClient(userId: string, clientId: string): Promise<OAuthConsent | null> {
      return this.findByActorAndClient({ userId }, clientId);
    },

    async findByActorAndClient(
      actor: { userId?: string; appUserId?: string },
      clientId: string
    ): Promise<OAuthConsent | null> {
      const isAppUser = Boolean(actor.appUserId);
      const actorId = actor.appUserId || actor.userId || '';
      if (!actorId) return null;
      return readWithFailover(
        'oauthConsents.findByActorAndClient',
        'oauth_consents',
        () =>
          isAppUser
            ? prisma.oAuthConsent.findUnique({ where: { appUserId_clientId: { appUserId: actorId, clientId } } })
            : prisma.oAuthConsent.findUnique({ where: { userId_clientId: { userId: actorId, clientId } } }),
        async () => {
          const col = await getMongoCollection<OAuthConsent>('oauth_consents');
          if (!col) return null;
          return stripMongoId(
            await col.findOne(
              isAppUser
                ? { appUserId: mongoEq(actorId), clientId: mongoEq(clientId) }
                : { userId: mongoEq(actorId), clientId: mongoEq(clientId) }
            )
          ) as OAuthConsent | null;
        },
        { cacheKey: `${isAppUser ? 'auc' : 'uc'}:${actorId}:${clientId}` }
      );
    },

    async upsert(userId: string, clientId: string, scopes: string[]): Promise<OAuthConsent> {
      return this.upsertForActor({ userId }, clientId, scopes);
    },

    async upsertForActor(
      actor: { userId?: string; appUserId?: string },
      clientId: string,
      scopes: string[]
    ): Promise<OAuthConsent> {
      const now = new Date();
      const isAppUser = Boolean(actor.appUserId);
      const doc: OAuthConsent = {
        id: crypto.randomUUID(),
        userId: actor.appUserId ? null : actor.userId ?? null,
        appUserId: actor.appUserId ?? null,
        clientId,
        scopes,
        version: 1,
        createdAt: now,
        updatedAt: now,
        revokedAt: null,
      };
      return writeEntityWithFailover({
        context: 'oauthConsents.upsert',
        collection: 'oauth_consents',
        recordKey: doc.id,
        doc,
        allowFkSkip: true,
        parentPendingKeys: [
          doc.appUserId ? `app_service_users:${doc.appUserId}` : doc.userId ? `users:${doc.userId}` : null,
          `oauth_clients:${doc.clientId}`,
        ],
        mongoFilter: isAppUser
          ? { appUserId: doc.appUserId, clientId }
          : { userId: doc.userId, clientId },
        pgWrite: () =>
          isAppUser
            ? prisma.oAuthConsent.upsert({
                where: { appUserId_clientId: { appUserId: doc.appUserId!, clientId } },
                create: doc,
                update: { scopes, revokedAt: null, version: { increment: 1 } },
              })
            : prisma.oAuthConsent.upsert({
                where: { userId_clientId: { userId: doc.userId!, clientId } },
                create: doc,
                update: { scopes, revokedAt: null, version: { increment: 1 } },
              }),
      });
    },

    async listWithClientForUser(userId: string): Promise<Array<OAuthConsent & { client: OAuthClient | null }>> {
      const rows = await readWithFailover(
        'oauthConsents.listWithClientForUser',
        'oauth_consents',
        () =>
          prisma.oAuthConsent.findMany({
            where: { userId, revokedAt: null },
            include: { client: true },
            orderBy: { updatedAt: 'desc' },
          }),
        async () => {
          const consentsCol = await getMongoCollection<OAuthConsent>('oauth_consents');
          const clientsCol = await getMongoCollection<OAuthClient>('oauth_clients');
          if (!consentsCol) return [];
          const consents = await consentsCol.find({ userId: mongoEq(userId), revokedAt: null }).sort({ updatedAt: -1 }).toArray();
          const clientIds = consents.map((c) => c.clientId);
          const clients = clientsCol && clientIds.length > 0 ? await clientsCol.find({ clientId: mongoIn(clientIds) }).toArray() : [];
          const clientMap = new Map(clients.map((cl) => [cl.clientId, stripMongoId(cl) as OAuthClient]));
          return consents.map((c) => ({ ...(stripMongoId(c) as OAuthConsent), client: clientMap.get(c.clientId) ?? null }));
        },
        { cacheKey: `forUser:${userId}` }
      );
      return rows ?? [];
    },

    async deleteAndRevokeTokens(userId: string, clientId: string): Promise<boolean> {
      return this.deleteAndRevokeTokensForActor({ userId }, clientId);
    },

    async deleteAndRevokeTokensForActor(
      actor: { userId?: string; appUserId?: string },
      clientId: string
    ): Promise<boolean> {
      ReadCache.invalidateRelated('oauth_consents');
      ReadCache.invalidateRelated('application_sessions');
      const revokedAt = new Date();
      const isAppUser = Boolean(actor.appUserId);
      const actorId = actor.appUserId || actor.userId || '';
      if (!actorId) return false;
      const whereActor = isAppUser ? { appUserId: actorId } : { userId: actorId };
      const mongoActor = isAppUser ? { appUserId: mongoEq(actorId) } : { userId: mongoEq(actorId) };
      let handledByPg = false;

      if (shouldTryPostgres()) {
        const start = Date.now();
        try {
          await withTimeout(
            prisma.$transaction([
              prisma.oAuthRefreshToken.updateMany({ where: { ...whereActor, clientId, revokedAt: null }, data: { revokedAt } }),
              prisma.applicationSession.updateMany({ where: { ...whereActor, clientId, revokedAt: null }, data: { revokedAt } }),
              prisma.oAuthConsent.deleteMany({ where: { ...whereActor, clientId } }),
            ]),
            writeTimeoutMs,
            'Postgres oauthConsents.deleteAndRevokeTokens'
          );
          markPostgresHealth(true, Date.now() - start);
          handledByPg = true;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'oauthConsents.deleteAndRevokeTokens');
        }
      }

      const mongoWork = (async () => {
        const consentsCol = await getMongoCollection<OAuthConsent>('oauth_consents');
        const refreshCol = await getMongoCollection('oauth_refresh_tokens');
        const appSessCol = await getMongoCollection<ApplicationSession>('application_sessions');
        if (refreshCol) await refreshCol.updateMany({ ...mongoActor, clientId: mongoEq(clientId), revokedAt: null }, { $set: { revokedAt } });
        if (appSessCol) await appSessCol.updateMany({ ...mongoActor, clientId: mongoEq(clientId), revokedAt: null }, { $set: { revokedAt } });
        if (consentsCol) await consentsCol.deleteMany({ ...mongoActor, clientId: mongoEq(clientId) });
      })();

      if (handledByPg) {
        trackMirror(mongoWork);
      } else {
        await mongoWork;
        recordPendingSync(
          'oauth_consents',
          isAppUser ? `app:${actorId}:${clientId}` : `${actorId}:${clientId}`,
          'delete'
        );
      }
      return true;
    },
  },

  oauthCodes: {
    async create(data: {
      codeHash: string;
      clientId: string;
      userId?: string | null;
      appUserId?: string | null;
      redirectUri: string;
      codeChallenge: string;
      codeChallengeMethod: string;
      scopes: string[];
      nonce: string | null;
      expiresAt: Date;
    }): Promise<OAuthAuthorizationCode> {
      const doc: OAuthAuthorizationCode = {
        id: crypto.randomUUID(),
        codeHash: data.codeHash,
        clientId: data.clientId,
        userId: data.appUserId ? null : data.userId ?? null,
        appUserId: data.appUserId ?? null,
        redirectUri: data.redirectUri,
        codeChallenge: data.codeChallenge,
        codeChallengeMethod: data.codeChallengeMethod,
        scopes: data.scopes,
        nonce: data.nonce,
        expiresAt: data.expiresAt,
        usedAt: null,
        createdAt: new Date(),
      };
      return writeEntityWithFailover({
        context: 'oauthCodes.create',
        collection: 'oauth_authorization_codes',
        recordKey: doc.id,
        doc,
        allowFkSkip: true,
        parentPendingKeys: [
          doc.appUserId ? `app_service_users:${doc.appUserId}` : doc.userId ? `users:${doc.userId}` : null,
          `oauth_clients:${doc.clientId}`,
        ],
        pgWrite: () => prisma.oAuthAuthorizationCode.create({ data: doc }),
      });
    },

    async findByCodeHashWithActor(
      codeHash: string
    ): Promise<(OAuthAuthorizationCode & { user: User | null; appUser: AppServiceUser | null }) | null> {
      return readWithFailover(
        'oauthCodes.findByCodeHashWithActor',
        'oauth_authorization_codes',
        () =>
          prisma.oAuthAuthorizationCode.findUnique({
            where: { codeHash },
            include: { user: true, appUser: true },
          }),
        async () => {
          const codesCol = await getMongoCollection<OAuthAuthorizationCode>('oauth_authorization_codes');
          const usersCol = await getMongoCollection<User>('users');
          const appUsersCol = await getMongoCollection<AppServiceUser>('app_service_users');
          if (!codesCol) return null;
          const codeDoc = stripMongoId(
            await codesCol.findOne({ codeHash: mongoEq(codeHash) })
          ) as OAuthAuthorizationCode | null;
          if (!codeDoc) return null;
          const user =
            codeDoc.userId && usersCol
              ? (stripMongoId(await usersCol.findOne({ id: mongoEq(codeDoc.userId) })) as User | null)
              : null;
          const appUser =
            codeDoc.appUserId && appUsersCol
              ? (stripMongoId(
                  await appUsersCol.findOne({ id: mongoEq(codeDoc.appUserId) })
                ) as AppServiceUser | null)
              : null;
          return user || appUser ? { ...codeDoc, user, appUser } : null;
        }
      );
    },

    async findByCodeHashWithUser(codeHash: string): Promise<(OAuthAuthorizationCode & { user: User }) | null> {
      const rec = await this.findByCodeHashWithActor(codeHash);
      if (!rec || !rec.user) return null;
      return { ...rec, user: rec.user };
    },

    async markUsed(id: string): Promise<void> {
      const usedAt = new Date();
      let handledByPg = false;

      if (shouldTryPostgres()) {
        const start = Date.now();
        try {
          const res = await withTimeout(
            prisma.oAuthAuthorizationCode.updateMany({ where: { id, usedAt: null }, data: { usedAt } }),
            writeTimeoutMs,
            'Postgres oauthCodes.markUsed'
          );
          markPostgresHealth(true, Date.now() - start);
          handledByPg = res.count > 0;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'oauthCodes.markUsed');
        }
      }

      const mongoWork = (async () => {
        const col = await getMongoCollection<OAuthAuthorizationCode>('oauth_authorization_codes');
        if (col) await col.updateOne({ id: mongoEq(id) }, { $set: { usedAt } });
      })();

      if (handledByPg) {
        trackMirror(mongoWork);
      } else {
        await mongoWork;
        recordPendingSync('oauth_authorization_codes', id, 'upsert', { usedAt });
      }
    },
  },

  oauthRefreshTokens: {
    async create(data: {
      tokenHash: string;
      clientId: string;
      userId?: string | null;
      appUserId?: string | null;
      scopes: string[];
      expiresAt: Date;
    }): Promise<OAuthRefreshToken> {
      const doc: OAuthRefreshToken = {
        id: crypto.randomUUID(),
        tokenHash: data.tokenHash,
        clientId: data.clientId,
        userId: data.appUserId ? null : data.userId ?? null,
        appUserId: data.appUserId ?? null,
        scopes: data.scopes,
        expiresAt: data.expiresAt,
        revokedAt: null,
        replacedByTokenHash: null,
        createdAt: new Date(),
      };
      return writeEntityWithFailover({
        context: 'oauthRefreshTokens.create',
        collection: 'oauth_refresh_tokens',
        recordKey: doc.tokenHash,
        uniqueField: 'tokenHash',
        doc,
        allowFkSkip: true,
        parentPendingKeys: [
          doc.appUserId ? `app_service_users:${doc.appUserId}` : doc.userId ? `users:${doc.userId}` : null,
          `oauth_clients:${doc.clientId}`,
        ],
        pgWrite: () => prisma.oAuthRefreshToken.create({ data: doc }),
      });
    },

    async findByTokenHashWithActor(
      tokenHash: string
    ): Promise<(OAuthRefreshToken & { user: User | null; appUser: AppServiceUser | null }) | null> {
      return readWithFailover(
        'oauthRefreshTokens.findActor',
        'oauth_refresh_tokens',
        () =>
          prisma.oAuthRefreshToken.findUnique({
            where: { tokenHash },
            include: { user: true, appUser: true },
          }),
        async () => {
          const col = await getMongoCollection<OAuthRefreshToken>('oauth_refresh_tokens');
          const uCol = await getMongoCollection<User>('users');
          const auCol = await getMongoCollection<AppServiceUser>('app_service_users');
          if (!col) return null;
          const doc = stripMongoId(
            await col.findOne({ tokenHash: mongoEq(tokenHash) })
          ) as OAuthRefreshToken | null;
          if (!doc) return null;
          const user =
            doc.userId && uCol
              ? (stripMongoId(await uCol.findOne({ id: mongoEq(doc.userId) })) as User | null)
              : null;
          const appUser =
            doc.appUserId && auCol
              ? (stripMongoId(await auCol.findOne({ id: mongoEq(doc.appUserId) })) as AppServiceUser | null)
              : null;
          return user || appUser ? { ...doc, user, appUser } : null;
        }
      );
    },

    async findByTokenHashWithUser(tokenHash: string): Promise<(OAuthRefreshToken & { user: User }) | null> {
      const rec = await this.findByTokenHashWithActor(tokenHash);
      if (!rec || !rec.user) return null;
      return { ...rec, user: rec.user };
    },

    async markRotated(id: string, tokenHash: string, replacedByTokenHash: string): Promise<void> {
      const revokedAt = new Date();
      let handledByPg = false;
      if (shouldTryPostgres()) {
        try {
          await withTimeout(
            prisma.oAuthRefreshToken.updateMany({ where: { id }, data: { revokedAt, replacedByTokenHash } }),
            writeTimeoutMs,
            'Postgres oauthRefreshTokens.markRotated'
          );
          handledByPg = true;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'oauthRefreshTokens.markRotated');
        }
      }
      const col = await getMongoCollection<OAuthRefreshToken>('oauth_refresh_tokens');
      if (col) await col.updateOne({ id: mongoEq(id) }, { $set: sanitizeMongoDoc({ revokedAt, replacedByTokenHash }) });
      if (!handledByPg) {
        recordPendingSync('oauth_refresh_tokens', tokenHash, 'upsert', {
          tokenHash,
          revokedAt,
          replacedByTokenHash,
        });
      }
    },

    async revokeForUserAndClient(userId: string, clientId?: string): Promise<void> {
      return this.revokeForActorAndClient({ userId }, clientId);
    },

    async revokeForActorAndClient(
      actor: { userId?: string; appUserId?: string },
      clientId?: string
    ): Promise<void> {
      const revokedAt = new Date();
      const isAppUser = Boolean(actor.appUserId);
      const actorId = actor.appUserId || actor.userId || '';
      if (!actorId) return;
      const where: Record<string, any> = isAppUser
        ? { appUserId: actorId, revokedAt: null }
        : { userId: actorId, revokedAt: null };
      if (clientId) where.clientId = clientId;
      if (shouldTryPostgres()) {
        try {
          await withTimeout(
            prisma.oAuthRefreshToken.updateMany({ where, data: { revokedAt } }),
            writeTimeoutMs,
            'Postgres oauthRefreshTokens.revoke'
          );
        } catch (err) {
          if (isPostgresTransientError(err)) handlePostgresFailure(err, 'oauthRefreshTokens.revoke');
        }
      }
      const col = await getMongoCollection<OAuthRefreshToken>('oauth_refresh_tokens');
      if (col) {
        await col.updateMany(
          {
            ...(isAppUser ? { appUserId: mongoEq(actorId) } : { userId: mongoEq(actorId) }),
            revokedAt: null,
            ...(clientId ? { clientId: mongoEq(clientId) } : {}),
          },
          { $set: { revokedAt } }
        );
      }
    },
  },

  applicationSessions: {
    async create(doc: ApplicationSession): Promise<ApplicationSession> {
      return writeEntityWithFailover({
        context: 'appSessions.create',
        collection: 'application_sessions',
        recordKey: doc.id,
        doc,
        allowFkSkip: true,
        parentPendingKeys: [
          doc.appUserId ? `app_service_users:${doc.appUserId}` : doc.userId ? `users:${doc.userId}` : null,
          `oauth_clients:${doc.clientId}`,
        ],
        pgWrite: () => prisma.applicationSession.create({ data: doc }),
      });
    },

    async findById(id: string): Promise<ApplicationSession | null> {
      return readWithFailover(
        'appSessions.findById',
        'application_sessions',
        () => prisma.applicationSession.findUnique({ where: { id } }),
        async () => {
          const col = await getMongoCollection<ApplicationSession>('application_sessions');
          if (!col) return null;
          return stripMongoId(await col.findOne({ id: mongoEq(id) })) as ApplicationSession | null;
        },
        { cacheKey: `id:${id}`, ttlMs: 10_000 }
      );
    },

    async listActiveForUser(userId: string, clientId?: string): Promise<ApplicationSession[]> {
      const now = new Date();
      const rows = await readWithFailover(
        'appSessions.listForUser',
        'application_sessions',
        () =>
          prisma.applicationSession.findMany({
            where: { userId, revokedAt: null, expiresAt: { gt: now }, ...(clientId ? { clientId } : {}) },
            orderBy: { lastActiveAt: 'desc' },
          }),
        async () => {
          const col = await getMongoCollection<ApplicationSession>('application_sessions');
          if (!col) return [];
          const docs = await col
            .find({
              userId: mongoEq(userId),
              revokedAt: null,
              expiresAt: { $gt: now },
              ...(clientId ? { clientId: mongoEq(clientId) } : {}),
            })
            .sort({ lastActiveAt: -1 })
            .toArray();
          return docs.map((d) => stripMongoId(d) as ApplicationSession);
        },
        { cacheKey: `user:${userId}:${clientId || ''}`, ttlMs: 10_000 }
      );
      return rows ?? [];
    },

    async listActiveForClientIds(clientIds: string[]): Promise<ApplicationSession[]> {
      if (clientIds.length === 0) return [];
      const now = new Date();
      const key = `clients:${[...clientIds].sort().join(',')}`;
      const rows = await readWithFailover(
        'appSessions.listForClients',
        'application_sessions',
        () =>
          prisma.applicationSession.findMany({
            where: { clientId: { in: clientIds }, revokedAt: null, expiresAt: { gt: now } },
            orderBy: { lastActiveAt: 'desc' },
          }),
        async () => {
          const col = await getMongoCollection<ApplicationSession>('application_sessions');
          if (!col) return [];
          const docs = await col
            .find({ clientId: mongoIn(clientIds), revokedAt: null, expiresAt: { $gt: now } })
            .sort({ lastActiveAt: -1 })
            .toArray();
          return docs.map((d) => stripMongoId(d) as ApplicationSession);
        },
        { cacheKey: key, ttlMs: 10_000 }
      );
      return rows ?? [];
    },

    async revokeById(id: string, userId?: string): Promise<boolean> {
      ReadCache.invalidateRelated('application_sessions');
      const revokedAt = new Date();
      const where: Record<string, any> = { id, revokedAt: null, ...(userId ? { userId } : {}) };
      let handledByPg = false;
      if (shouldTryPostgres()) {
        try {
          await withTimeout(
            prisma.applicationSession.updateMany({ where, data: { revokedAt } }),
            writeTimeoutMs,
            'Postgres appSessions.revokeById'
          );
          handledByPg = true;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'appSessions.revokeById');
        }
      }
      const col = await getMongoCollection<ApplicationSession>('application_sessions');
      if (col) {
        await col.updateMany(
          { id: mongoEq(id), revokedAt: null, ...(userId ? { userId: mongoEq(userId) } : {}) },
          { $set: { revokedAt } }
        );
      }
      if (!handledByPg) recordPendingSync('application_sessions', id, 'upsert', { revokedAt });
      return true;
    },

    async revokeByUserAndClient(userId: string, clientId: string): Promise<number> {
      return this.revokeByActorAndClient({ userId }, clientId);
    },

    async revokeByActorAndClient(
      actor: { userId?: string; appUserId?: string },
      clientId: string
    ): Promise<number> {
      ReadCache.invalidateRelated('application_sessions');
      const revokedAt = new Date();
      const isAppUser = Boolean(actor.appUserId);
      const actorId = actor.appUserId || actor.userId || '';
      if (!actorId) return 0;
      let count = 0;
      if (shouldTryPostgres()) {
        try {
          const r = await withTimeout(
            prisma.applicationSession.updateMany({
              where: isAppUser
                ? { appUserId: actorId, clientId, revokedAt: null }
                : { userId: actorId, clientId, revokedAt: null },
              data: { revokedAt },
            }),
            writeTimeoutMs,
            'Postgres appSessions.revokeByActorAndClient'
          );
          count = r.count;
        } catch (err) {
          if (isPostgresTransientError(err)) handlePostgresFailure(err, 'appSessions.revokeByActorAndClient');
        }
      }
      const col = await getMongoCollection<ApplicationSession>('application_sessions');
      if (col) {
        const mr = await col.updateMany(
          {
            ...(isAppUser ? { appUserId: mongoEq(actorId) } : { userId: mongoEq(actorId) }),
            clientId: mongoEq(clientId),
            revokedAt: null,
          },
          { $set: { revokedAt } }
        );
        if (mr.modifiedCount > count) count = mr.modifiedCount;
      }
      return count;
    },

    async revokeAllForUser(userId: string): Promise<number> {
      return this.revokeAllForActor({ userId });
    },

    async revokeAllForActor(actor: { userId?: string; appUserId?: string }): Promise<number> {
      ReadCache.invalidateRelated('application_sessions');
      const revokedAt = new Date();
      const isAppUser = Boolean(actor.appUserId);
      const actorId = actor.appUserId || actor.userId || '';
      if (!actorId) return 0;
      let count = 0;
      if (shouldTryPostgres()) {
        try {
          const r = await withTimeout(
            prisma.applicationSession.updateMany({
              where: isAppUser ? { appUserId: actorId, revokedAt: null } : { userId: actorId, revokedAt: null },
              data: { revokedAt },
            }),
            writeTimeoutMs,
            'Postgres appSessions.revokeAllForActor'
          );
          count = r.count;
        } catch (err) {
          if (isPostgresTransientError(err)) handlePostgresFailure(err, 'appSessions.revokeAllForActor');
        }
      }
      const col = await getMongoCollection<ApplicationSession>('application_sessions');
      if (col) {
        const mr = await col.updateMany(
          { ...(isAppUser ? { appUserId: mongoEq(actorId) } : { userId: mongoEq(actorId) }), revokedAt: null },
          { $set: { revokedAt } }
        );
        if (mr.modifiedCount > count) count = mr.modifiedCount;
      }
      return count;
    },
  },

  verificationTokens: {
    async createForUser(
      userId: string,
      tokenHash: string,
      otpCode: string,
      expiresAt: Date
    ): Promise<EmailVerificationToken> {
      const now = new Date();
      const doc: EmailVerificationToken = {
        id: crypto.randomUUID(),
        userId,
        tokenHash,
        otpCode,
        expiresAt,
        usedAt: null,
        createdAt: now,
      };

      if (shouldTryPostgres() && !pendingSyncMap.has(`users:${userId}`)) {
        const start = Date.now();
        try {
          await withTimeout(
            prisma.emailVerificationToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: now } }),
            writeTimeoutMs,
            'Postgres verificationTokens.invalidate'
          );
          const created = await withTimeout(
            prisma.emailVerificationToken.create({ data: doc }),
            writeTimeoutMs,
            'Postgres verificationTokens.create'
          );
          markPostgresHealth(true, Date.now() - start);
          trackMirror(
            (async () => {
              const col = await getMongoCollection<EmailVerificationToken>('email_verification_tokens');
              if (col) {
                await col.updateMany({ userId: mongoEq(userId), usedAt: null }, { $set: { usedAt: now } });
                await col.updateOne({ id: mongoEq(created.id) }, { $set: sanitizeMongoDoc(created) }, { upsert: true });
              }
            })()
          );
          return created;
        } catch (err) {
          if (!isForeignKeyError(err)) {
            if (!isPostgresTransientError(err)) throw err;
            handlePostgresFailure(err, 'verificationTokens.create');
          }
        }
      }

      const col = await getMongoCollection<EmailVerificationToken>('email_verification_tokens');
      if (!col) throw new Error('Both PostgreSQL and MongoDB are unavailable.');
      await col.updateMany({ userId: mongoEq(userId), usedAt: null }, { $set: { usedAt: now } });
      await col.insertOne(sanitizeMongoDoc(doc));
      recordPendingSync('email_verification_tokens', doc.id, 'upsert', doc as unknown as Record<string, unknown>);
      return doc;
    },

    async findByOtpOrTokenHash(
      identifier: string,
      tokenHash: string,
      isOtp: boolean
    ): Promise<(EmailVerificationToken & { user: User }) | null> {
      return readWithFailover(
        'verificationTokens.find',
        'email_verification_tokens',
        async () => {
          if (isOtp) {
            let rec = await prisma.emailVerificationToken.findFirst({
              where: { otpCode: identifier, usedAt: null },
              include: { user: true },
              orderBy: { createdAt: 'desc' },
            });
            if (!rec) {
              rec = await prisma.emailVerificationToken.findFirst({
                where: { otpCode: identifier },
                include: { user: true },
                orderBy: { createdAt: 'desc' },
              });
            }
            return rec;
          }
          return prisma.emailVerificationToken.findUnique({ where: { tokenHash }, include: { user: true } });
        },
        async () => {
          const col = await getMongoCollection<EmailVerificationToken>('email_verification_tokens');
          const usersCol = await getMongoCollection<User>('users');
          if (!col || !usersCol) return null;
          let rec: EmailVerificationToken | null = null;
          if (isOtp) {
            rec = stripMongoId(await col.findOne({ otpCode: mongoEq(identifier), usedAt: null }, { sort: { createdAt: -1 } })) as EmailVerificationToken | null;
            if (!rec) {
              rec = stripMongoId(await col.findOne({ otpCode: mongoEq(identifier) }, { sort: { createdAt: -1 } })) as EmailVerificationToken | null;
            }
          } else {
            rec = stripMongoId(await col.findOne({ tokenHash: mongoEq(tokenHash) })) as EmailVerificationToken | null;
          }
          if (!rec) return null;
          const user = stripMongoId(await usersCol.findOne({ id: mongoEq(rec.userId) })) as User | null;
          return user ? { ...rec, user } : null;
        }
      );
    },

    async markVerified(tokenId: string, userId: string): Promise<void> {
      const now = new Date();
      let handledByPg = false;

      if (shouldTryPostgres() && !pendingSyncMap.has(`users:${userId}`)) {
        const start = Date.now();
        try {
          const [tokRes, usrRes] = await withTimeout(
            prisma.$transaction([
              prisma.emailVerificationToken.updateMany({ where: { id: tokenId }, data: { usedAt: now } }),
              prisma.user.updateMany({ where: { id: userId }, data: { emailVerified: true, emailVerifiedAt: now } }),
            ]),
            writeTimeoutMs,
            'Postgres verificationTokens.markVerified'
          );
          markPostgresHealth(true, Date.now() - start);
          handledByPg = tokRes.count > 0 && usrRes.count > 0;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'verificationTokens.markVerified');
        }
      }

      const mongoWork = (async () => {
        const col = await getMongoCollection<EmailVerificationToken>('email_verification_tokens');
        const usersCol = await getMongoCollection<User>('users');
        if (col) await col.updateOne({ id: mongoEq(tokenId) }, { $set: { usedAt: now } });
        if (usersCol) {
          await usersCol.updateOne({ id: mongoEq(userId) }, { $set: { emailVerified: true, emailVerifiedAt: now, updatedAt: now } });
        }
      })();

      if (handledByPg) {
        trackMirror(mongoWork);
      } else {
        await mongoWork;
        recordPendingSync('email_verification_tokens', tokenId, 'upsert', { usedAt: now });
        recordPendingSync('users', userId, 'upsert', { emailVerified: true, emailVerifiedAt: now });
      }
    },
  },

  auditLogs: {
    writeAsync(entry: Omit<AuditLogDoc, 'id' | 'timestamp'>): AuditLogDoc {
      ReadCache.invalidateRelated('audit_logs');
      const doc: AuditLogDoc = {
        ...entry,
        actorSuperAdminId: entry.actorSuperAdminId ?? null,
        actorAppUserId: entry.actorAppUserId ?? null,
        id: crypto.randomUUID(),
        timestamp: new Date(),
      };

      void (async () => {
        try {
          const col = await getMongoCollection<AuditLogDoc>('audit_logs');
          if (col) {
            await col.insertOne(sanitizeMongoDoc(doc));
            markMongoHealth(true);
          }
        } catch (err) {
          logger.warn('Async MongoDB audit log write failed', {
            action: doc.action,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      })();

      const actorPending =
        (doc.actorUserId && pendingSyncMap.has(`users:${doc.actorUserId}`)) ||
        (doc.actorSuperAdminId && pendingSyncMap.has(`superadmin_users:${doc.actorSuperAdminId}`)) ||
        (doc.actorAppUserId && pendingSyncMap.has(`app_service_users:${doc.actorAppUserId}`));
      if (shouldTryPostgres() && !actorPending) {
        void (async () => {
          try {
            await prisma.auditLog.create({
              data: {
                id: doc.id,
                timestamp: doc.timestamp,
                actorUserId: doc.actorUserId,
                actorSuperAdminId: doc.actorSuperAdminId ?? null,
                actorAppUserId: doc.actorAppUserId ?? null,
                action: doc.action,
                resourceType: doc.resourceType,
                resourceId: doc.resourceId,
                status: doc.status,
                ipAddress: doc.ipAddress,
                userAgent: doc.userAgent,
                metadata: doc.metadata ? (doc.metadata as any) : undefined,
              },
            });
          } catch {
            // Non-blocking mirror errors ignored
          }
        })();
      }

      return doc;
    },

    async findForUser(userId: string, limit = 20): Promise<AuditLogDoc[]> {
      try {
        const col = await getMongoCollection<AuditLogDoc>('audit_logs');
        if (col) {
          const docs = await col
            .find({ $or: [{ actorUserId: mongoEq(userId) }, { resourceId: mongoEq(userId), resourceType: 'USER' }] })
            .sort({ timestamp: -1 })
            .limit(limit)
            .toArray();
          if (docs.length > 0) return docs.map((d) => stripMongoId(d) as AuditLogDoc);
        }
      } catch {
        // Fallback below
      }

      if (shouldTryPostgres()) {
        try {
          const pgLogs = await withTimeout(
            prisma.auditLog.findMany({
              where: { OR: [{ actorUserId: userId }, { resourceId: userId, resourceType: 'USER' }] },
              orderBy: { timestamp: 'desc' },
              take: limit,
            }),
            readTimeoutMs,
            'Postgres auditLogs.findForUser'
          );
          return pgLogs.map((l) => ({
            id: l.id,
            timestamp: l.timestamp,
            actorUserId: l.actorUserId,
            action: l.action,
            resourceType: l.resourceType,
            resourceId: l.resourceId,
            status: l.status,
            ipAddress: l.ipAddress,
            userAgent: l.userAgent,
            metadata: (l.metadata as Record<string, unknown> | null) ?? null,
          }));
        } catch (err) {
          if (isPostgresTransientError(err)) handlePostgresFailure(err, 'auditLogs.findForUser');
        }
      }
      return [];
    },

    async findRecentForUserAndClient(userId: string, clientId: string, limit = 5): Promise<AuditLogDoc[]> {
      try {
        const col = await getMongoCollection<AuditLogDoc>('audit_logs');
        if (col) {
          const docs = await col
            .find({ actorUserId: mongoEq(userId), resourceType: 'OAUTH_CLIENT', resourceId: mongoEq(clientId) })
            .sort({ timestamp: -1 })
            .limit(limit)
            .toArray();
          if (docs.length > 0) return docs.map((d) => stripMongoId(d) as AuditLogDoc);
        }
      } catch {
        // Fallback below
      }

      if (shouldTryPostgres()) {
        try {
          const pgLogs = await withTimeout(
            prisma.auditLog.findMany({
              where: { actorUserId: userId, resourceType: 'OAUTH_CLIENT', resourceId: clientId },
              orderBy: { timestamp: 'desc' },
              take: limit,
            }),
            readTimeoutMs,
            'Postgres auditLogs.findRecentForUserAndClient'
          );
          return pgLogs.map((l) => ({
            id: l.id,
            timestamp: l.timestamp,
            actorUserId: l.actorUserId,
            action: l.action,
            resourceType: l.resourceType,
            resourceId: l.resourceId,
            status: l.status,
            ipAddress: l.ipAddress,
            userAgent: l.userAgent,
            metadata: (l.metadata as Record<string, unknown> | null) ?? null,
          }));
        } catch (err) {
          if (isPostgresTransientError(err)) handlePostgresFailure(err, 'auditLogs.findRecentForUserAndClient');
        }
      }
      return [];
    },

    async findForResourceIds(resourceIds: string[], limit = 25): Promise<AuditLogDoc[]> {
      if (resourceIds.length === 0) return [];
      try {
        const col = await getMongoCollection<AuditLogDoc>('audit_logs');
        if (col) {
          const docs = await col.find({ resourceId: mongoIn(resourceIds) }).sort({ timestamp: -1 }).limit(limit).toArray();
          if (docs.length > 0) return docs.map((d) => stripMongoId(d) as AuditLogDoc);
        }
      } catch {
        // Fallback below
      }
      if (shouldTryPostgres()) {
        try {
          const pgLogs = await withTimeout(
            prisma.auditLog.findMany({ where: { resourceId: { in: resourceIds } }, orderBy: { timestamp: 'desc' }, take: limit }),
            readTimeoutMs,
            'Postgres auditLogs.findForResources'
          );
          return pgLogs.map((l) => ({
            id: l.id,
            timestamp: l.timestamp,
            actorUserId: l.actorUserId,
            action: l.action,
            resourceType: l.resourceType,
            resourceId: l.resourceId,
            status: l.status,
            ipAddress: l.ipAddress,
            userAgent: l.userAgent,
            metadata: (l.metadata as Record<string, unknown> | null) ?? null,
          }));
        } catch (err) {
          if (isPostgresTransientError(err)) handlePostgresFailure(err, 'auditLogs.findForResources');
        }
      }
      return [];
    },

    async findAdminLogs(options?: { limit?: number; offset?: number; action?: string }) {
      const limit = options?.limit ?? 50;
      const offset = options?.offset ?? 0;
      const action = options?.action;
      const cacheKey = `adminLogs:${limit}:${offset}:${action || ''}`;
      const cached = ReadCache.get<{ logs: any[]; total: number; limit: number; offset: number }>('audit_logs', cacheKey);
      if (cached) return cached;

      try {
        const col = await getMongoCollection<AuditLogDoc>('audit_logs');
        const uCol = await getMongoCollection<User>('users');
        const saCol = await getMongoCollection<SuperAdminUser>('superadmin_users');
        const auCol = await getMongoCollection<AppServiceUser>('app_service_users');
        if (col) {
          const filter: Record<string, any> = action ? { action: mongoEq(action) } : {};
          const [docs, total] = await Promise.all([
            col.find(filter).sort({ timestamp: -1 }).skip(offset).limit(limit).toArray(),
            col.countDocuments(filter),
          ]);
          if (docs.length > 0) {
            const actorIds = docs.map((d) => d.actorUserId).filter((x): x is string => Boolean(x));
            const saIds = docs.map((d) => d.actorSuperAdminId).filter((x): x is string => Boolean(x));
            const auIds = docs.map((d) => d.actorAppUserId).filter((x): x is string => Boolean(x));
            const [users, superAdmins, appUsers] = await Promise.all([
              uCol && actorIds.length > 0 ? uCol.find({ id: mongoIn(actorIds) }).toArray() : Promise.resolve([]),
              saCol && saIds.length > 0 ? saCol.find({ id: mongoIn(saIds) }).toArray() : Promise.resolve([]),
              auCol && auIds.length > 0 ? auCol.find({ id: mongoIn(auIds) }).toArray() : Promise.resolve([]),
            ]);
            const uMap = new Map(users.map((u) => [u.id, { id: u.id, email: u.email, firstName: u.firstName, lastName: u.lastName }]));
            const saMap = new Map(superAdmins.map((sa) => [sa.id, { id: sa.id, email: sa.email, firstName: sa.firstName, lastName: sa.lastName }]));
            const auMap = new Map(appUsers.map((au) => [au.id, { id: au.id, email: au.email, firstName: au.firstName, lastName: au.lastName }]));
            const res = {
              logs: docs.map((d) => ({
                ...(stripMongoId(d) as AuditLogDoc),
                actor:
                  (d.actorUserId ? uMap.get(d.actorUserId) : null) ??
                  (d.actorSuperAdminId ? saMap.get(d.actorSuperAdminId) : null) ??
                  (d.actorAppUserId ? auMap.get(d.actorAppUserId) : null) ??
                  null,
              })),
              total,
              limit,
              offset,
            };
            ReadCache.set('audit_logs', cacheKey, res, 10_000);
            return res;
          }
        }
      } catch {
        // Fallback below
      }

      if (shouldTryPostgres()) {
        try {
          const where = action ? { action } : {};
          const [logs, total] = await withTimeout(
            Promise.all([
              prisma.auditLog.findMany({
                where,
                orderBy: { timestamp: 'desc' },
                take: limit,
                skip: offset,
                include: {
                  actor: { select: { id: true, email: true, firstName: true, lastName: true } },
                  actorSuperAdmin: { select: { id: true, email: true, firstName: true, lastName: true } },
                  actorAppUser: { select: { id: true, email: true, firstName: true, lastName: true } },
                },
              }),
              prisma.auditLog.count({ where }),
            ]),
            readTimeoutMs,
            'Postgres auditLogs.findAdminLogs'
          );
          const res = {
            logs: logs.map(({ actorSuperAdmin, actorAppUser, actor, ...rest }) => ({
              ...rest,
              actor: actor ?? actorSuperAdmin ?? actorAppUser ?? null,
            })),
            total,
            limit,
            offset,
          };
          ReadCache.set('audit_logs', cacheKey, res, 10_000);
          return res;
        } catch (err) {
          if (isPostgresTransientError(err)) handlePostgresFailure(err, 'auditLogs.findAdminLogs');
        }
      }

      return { logs: [], total: 0, limit, offset };
    },
  },

  sync: {
    ensureHydrated: ensureSyncQueueHydrated,
    replayPending: triggerSyncReplay,
    flushMirrors: flushInFlightMirrors,
  },
};
