import crypto from 'crypto';
import {
  EmailVerificationToken,
  OAuthAuthorizationCode,
  OAuthClient,
  OAuthConsent,
  Organization,
  Membership,
  Session,
  User,
} from '@prisma/client';
import { prisma } from '../config/database.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import {
  getMongoCollection,
  isPostgresHealthy,
  markPostgresHealth,
  markMongoHealth,
} from './mongo.js';

export interface AuditLogDoc {
  id: string;
  timestamp: Date;
  actorUserId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  status: string;
  ipAddress: string | null;
  userAgent: string | null;
  metadata: Record<string, unknown> | null;
}

export interface PendingSyncItem {
  id: string;
  collection: string;
  operation: 'upsert' | 'delete';
  queuedAt: string;
  payload?: Record<string, unknown>;
}

const TRANSIENT_PRISMA_CODES = new Set(['P1001', 'P1002', 'P1008', 'P1017', 'P2024']);

function isForeignKeyError(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && (err as { code?: string }).code === 'P2003');
}

let readTimeoutMs = env.DB_READ_TIMEOUT_MS || 1500;
let writeTimeoutMs = env.DB_WRITE_TIMEOUT_MS || 3000;
let postgresRetryAfterMs = 0;
const POSTGRES_COOLDOWN_MS = 10_000;

const pendingSyncMap = new Map<string, PendingSyncItem>();
const pendingCollections = new Set<string>();
const inFlightMirrors = new Set<Promise<void>>();

export function setResilientTimeouts(options: { readMs?: number; writeMs?: number }) {
  if (typeof options.readMs === 'number') readTimeoutMs = options.readMs;
  if (typeof options.writeMs === 'number') writeTimeoutMs = options.writeMs;
}

export function resetPostgresCircuitBreaker() {
  postgresRetryAfterMs = 0;
  pendingSyncMap.clear();
  pendingCollections.clear();
  markPostgresHealth(true, null);
}

export function getPendingSyncQueue(): PendingSyncItem[] {
  return Array.from(pendingSyncMap.values());
}

export function getPendingSyncCount(): number {
  return pendingSyncMap.size;
}

function recordPendingSync(
  collection: string,
  id: string,
  operation: 'upsert' | 'delete',
  payload?: Record<string, unknown>
) {
  pendingCollections.add(collection);
  pendingSyncMap.set(`${collection}:${id}`, {
    id,
    collection,
    operation,
    queuedAt: new Date().toISOString(),
    payload,
  });
}

async function flushInFlightMirrors(): Promise<void> {
  if (inFlightMirrors.size === 0) return;
  await Promise.allSettled(Array.from(inFlightMirrors));
}

function trackMirror(promise: Promise<void>) {
  inFlightMirrors.add(promise);
  void promise.finally(() => {
    inFlightMirrors.delete(promise);
  });
}

function stripMongoId<T extends Record<string, any>>(doc: T | null): Omit<T, '_id'> | null {
  if (!doc) return null;
  const { _id, ...rest } = doc;
  return rest as Omit<T, '_id'>;
}

export function isPostgresTransientError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const anyErr = err as { code?: string; message?: string; name?: string };
  if (anyErr.code && TRANSIENT_PRISMA_CODES.has(anyErr.code)) return true;
  if (anyErr.code === 'DB_TIMEOUT') return true;

  const msg = (anyErr.message || '').toLowerCase();
  return (
    msg.includes('timed out') ||
    msg.includes("can't reach database server") ||
    msg.includes('connection terminated') ||
    msg.includes('econnrefused') ||
    msg.includes('etimedout') ||
    msg.includes('server closed the connection') ||
    msg.includes('prisma client could not') ||
    anyErr.name === 'PrismaClientInitializationError'
  );
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          const err = new Error(`${label} timed out after ${ms}ms`) as Error & { code?: string };
          err.code = 'DB_TIMEOUT';
          reject(err);
        }, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function shouldTryPostgres(): boolean {
  if (!isPostgresHealthy() && Date.now() < postgresRetryAfterMs) {
    return false;
  }
  return true;
}

function handlePostgresFailure(err: unknown, context: string) {
  const message = err instanceof Error ? err.message : String(err);
  postgresRetryAfterMs = Date.now() + POSTGRES_COOLDOWN_MS;
  markPostgresHealth(false, null, message);
  logger.warn(`PostgreSQL unavailable in ${context}; failing over to MongoDB`, { error: message });
}

async function readWithFailover<T>(
  context: string,
  collection: string,
  pgFn: () => Promise<T | null>,
  mongoFn: () => Promise<T | null>
): Promise<T | null> {
  // If this collection has un-synced failover mutations, read from MongoDB first so stale Postgres rows are not returned
  if (pendingCollections.has(collection)) {
    await flushInFlightMirrors();
    const mongoRes = await mongoFn();
    if (mongoRes !== null) {
      return mongoRes;
    }
  }

  if (shouldTryPostgres()) {
    const start = Date.now();
    try {
      const result = await withTimeout(pgFn(), readTimeoutMs, `Postgres ${context}`);
      markPostgresHealth(true, Date.now() - start);
      if (result !== null) {
        return result;
      }
      if (pendingSyncMap.size > 0) {
        await flushInFlightMirrors();
        return await mongoFn();
      }
      return null;
    } catch (err) {
      if (!isPostgresTransientError(err)) {
        throw err;
      }
      handlePostgresFailure(err, context);
    }
  }

  await flushInFlightMirrors();
  return mongoFn();
}

function mirrorToMongo(collectionName: string, doc: Record<string, any>, uniqueField = 'id') {
  const p = (async () => {
    try {
      const col = await getMongoCollection(collectionName);
      if (!col) return;
      await col.updateOne(
        { [uniqueField]: doc[uniqueField] },
        { $set: doc },
        { upsert: true }
      );
      markMongoHealth(true);
    } catch (err) {
      logger.warn(`Async MongoDB mirror failed for ${collectionName}`, {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  })();
  trackMirror(p);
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
          return stripMongoId(await col.findOne({ id })) as User | null;
        }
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
          return stripMongoId(await col.findOne({ email: normalized })) as User | null;
        }
      );
    },

    async create(data: {
      email: string;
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
        createdAt: now,
        updatedAt: now,
      };

      if (shouldTryPostgres()) {
        const start = Date.now();
        try {
          const created = await withTimeout(
            prisma.user.create({ data: doc }),
            writeTimeoutMs,
            'Postgres users.create'
          );
          markPostgresHealth(true, Date.now() - start);
          void mirrorToMongo('users', created);
          return created;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'users.create');
        }
      }

      const col = await getMongoCollection<User>('users');
      if (!col) throw new Error('Both PostgreSQL and MongoDB are unavailable.');
      await col.updateOne({ email: doc.email }, { $setOnInsert: doc }, { upsert: true });
      const stored = stripMongoId(await col.findOne({ email: doc.email })) as User;
      recordPendingSync('users', stored.id, 'upsert', stored as unknown as Record<string, unknown>);
      return stored;
    },

    async update(id: string, patch: Partial<User>): Promise<User> {
      const updatedPatch = { ...patch, updatedAt: new Date() };

      if (shouldTryPostgres()) {
        const start = Date.now();
        try {
          const updated = await withTimeout(
            prisma.user.update({ where: { id }, data: updatedPatch }),
            writeTimeoutMs,
            'Postgres users.update'
          );
          markPostgresHealth(true, Date.now() - start);
          void mirrorToMongo('users', updated);
          return updated;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'users.update');
        }
      }

      const col = await getMongoCollection<User>('users');
      if (!col) throw new Error('Both PostgreSQL and MongoDB are unavailable.');
      await col.updateOne({ id }, { $set: updatedPatch });
      const updated = stripMongoId(await col.findOne({ id })) as User | null;
      if (!updated) throw new Error(`User ${id} not found in MongoDB failover store.`);
      recordPendingSync('users', id, 'upsert', updatedPatch as Record<string, unknown>);
      return updated;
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

      if (shouldTryPostgres() && !pendingSyncMap.has(`users:${data.userId}`)) {
        const start = Date.now();
        try {
          const created = await withTimeout(
            prisma.session.create({ data: doc }),
            writeTimeoutMs,
            'Postgres sessions.create'
          );
          markPostgresHealth(true, Date.now() - start);
          trackMirror(
            (async () => {
              const col = await getMongoCollection<Session>('sessions');
              if (col) await col.updateOne({ id: created.id }, { $set: created }, { upsert: true });
            })()
          );
          return created;
        } catch (err) {
          if (isForeignKeyError(err)) {
            // Parent user exists only in MongoDB failover store
          } else if (!isPostgresTransientError(err)) {
            throw err;
          } else {
            handlePostgresFailure(err, 'sessions.create');
          }
        }
      }

      const col = await getMongoCollection<Session>('sessions');
      if (!col) throw new Error('Both PostgreSQL and MongoDB are unavailable.');
      await col.insertOne(doc);
      recordPendingSync('sessions', doc.id, 'upsert', doc as unknown as Record<string, unknown>);
      return doc;
    },

    async findByTokenHashWithUser(
      tokenHash: string
    ): Promise<{ session: Session; user: User } | null> {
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
          const session = stripMongoId(await sessionsCol.findOne({ tokenHash })) as Session | null;
          if (!session) return null;
          const user = stripMongoId(await usersCol.findOne({ id: session.userId })) as User | null;
          if (!user) return null;
          return { session, user };
        }
      );
    },

    async updateById(id: string, patch: Partial<Session>): Promise<void> {
      if (shouldTryPostgres()) {
        const start = Date.now();
        try {
          await withTimeout(
            prisma.session.update({ where: { id }, data: patch }),
            writeTimeoutMs,
            'Postgres sessions.updateById'
          );
          markPostgresHealth(true, Date.now() - start);
          void (async () => {
            const col = await getMongoCollection<Session>('sessions');
            if (col) await col.updateOne({ id }, { $set: patch });
          })();
          return;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'sessions.updateById');
        }
      }

      const col = await getMongoCollection<Session>('sessions');
      if (col) {
        await col.updateOne({ id }, { $set: patch });
        recordPendingSync('sessions', id, 'upsert', patch as Record<string, unknown>);
      }
    },

    async revokeByTokenHash(tokenHash: string): Promise<boolean> {
      const revokedAt = new Date();
      let handledByPg = false;

      if (shouldTryPostgres()) {
        const start = Date.now();
        try {
          await withTimeout(
            prisma.session.updateMany({
              where: { tokenHash, revokedAt: null },
              data: { revokedAt },
            }),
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
        if (col) {
          await col.updateMany({ tokenHash, revokedAt: null }, { $set: { revokedAt } });
        }
      })();

      if (handledByPg) {
        void mirrorPromise;
      } else {
        await mirrorPromise;
        recordPendingSync('sessions', tokenHash, 'upsert', { revokedAt });
      }

      return true;
    },

    async revokeById(sessionId: string, userId?: string): Promise<boolean> {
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
          await withTimeout(
            prisma.session.updateMany({ where, data: { revokedAt } }),
            writeTimeoutMs,
            'Postgres sessions.revokeById'
          );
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
          await col.updateMany(where, { $set: { revokedAt } });
        }
      })();

      if (handledByPg) {
        void mirrorPromise;
      } else {
        await mirrorPromise;
        recordPendingSync('sessions', sessionId, 'upsert', { revokedAt });
      }
      return true;
    },

    async revokeAllForUser(userId: string, exceptSessionId?: string): Promise<number> {
      const revokedAt = new Date();
      let count = 0;
      let handledByPg = false;

      if (shouldTryPostgres()) {
        const start = Date.now();
        try {
          const result = await withTimeout(
            prisma.session.updateMany({
              where: {
                userId,
                revokedAt: null,
                ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
              },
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
          {
            userId,
            revokedAt: null,
            ...(exceptSessionId ? { id: { $ne: exceptSessionId } } : {}),
          },
          { $set: { revokedAt } }
        );
        return res.modifiedCount;
      })();

      if (handledByPg) {
        void mirrorPromise;
      } else {
        count = await mirrorPromise;
        recordPendingSync('sessions', `user:${userId}`, 'upsert', { revokedAt });
      }

      return count;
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
          return stripMongoId(await col.findOne({ id })) as Organization | null;
        }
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
          return stripMongoId(await col.findOne({ slug: normalized })) as Organization | null;
        }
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
        }
      );
      return rows ?? [];
    },

    async upsert(org: Organization): Promise<Organization> {
      if (shouldTryPostgres()) {
        const start = Date.now();
        try {
          const saved = await withTimeout(
            prisma.organization.upsert({
              where: { slug: org.slug },
              create: org,
              update: {
                name: org.name,
                logoUrl: org.logoUrl,
                primaryColor: org.primaryColor,
                loginTitle: org.loginTitle,
                requireMfa: org.requireMfa,
                isActive: org.isActive,
              },
            }),
            writeTimeoutMs,
            'Postgres organizations.upsert'
          );
          markPostgresHealth(true, Date.now() - start);
          void mirrorToMongo('organizations', saved);
          return saved;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'organizations.upsert');
        }
      }

      const col = await getMongoCollection<Organization>('organizations');
      if (!col) throw new Error('Both PostgreSQL and MongoDB are unavailable.');
      await col.updateOne({ slug: org.slug }, { $set: org }, { upsert: true });
      recordPendingSync('organizations', org.id, 'upsert', org as unknown as Record<string, unknown>);
      return org;
    },
  },

  memberships: {
    async findByUserAndOrg(userId: string, organizationId: string): Promise<Membership | null> {
      return readWithFailover(
        'memberships.findByUserAndOrg',
        'memberships',
        () =>
          prisma.membership.findUnique({
            where: { userId_organizationId: { userId, organizationId } },
          }),
        async () => {
          const col = await getMongoCollection<Membership>('memberships');
          if (!col) return null;
          return stripMongoId(await col.findOne({ userId, organizationId })) as Membership | null;
        }
      );
    },

    async upsert(membership: Membership): Promise<Membership> {
      if (shouldTryPostgres()) {
        const start = Date.now();
        try {
          const saved = await withTimeout(
            prisma.membership.upsert({
              where: {
                userId_organizationId: {
                  userId: membership.userId,
                  organizationId: membership.organizationId,
                },
              },
              create: membership,
              update: {
                role: membership.role,
                permissions: membership.permissions,
                department: membership.department,
                allowedServices: membership.allowedServices,
              },
            }),
            writeTimeoutMs,
            'Postgres memberships.upsert'
          );
          markPostgresHealth(true, Date.now() - start);
          void mirrorToMongo('memberships', saved);
          return saved;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'memberships.upsert');
        }
      }

      const col = await getMongoCollection<Membership>('memberships');
      if (!col) throw new Error('Both PostgreSQL and MongoDB are unavailable.');
      await col.updateOne(
        { userId: membership.userId, organizationId: membership.organizationId },
        { $set: membership },
        { upsert: true }
      );
      recordPendingSync(
        'memberships',
        membership.id,
        'upsert',
        membership as unknown as Record<string, unknown>
      );
      return membership;
    },

    async listForUser(userId: string): Promise<Array<Membership & { organization: Organization }>> {
      const rows = await readWithFailover(
        'memberships.listForUser',
        'memberships',
        () =>
          prisma.membership.findMany({
            where: { userId },
            include: { organization: true },
            orderBy: { createdAt: 'desc' },
          }),
        async () => {
          const memCol = await getMongoCollection<Membership>('memberships');
          const orgCol = await getMongoCollection<Organization>('organizations');
          if (!memCol || !orgCol) return [];
          const mems = await memCol.find({ userId }).sort({ createdAt: -1 }).toArray();
          const orgIds = mems.map((m) => m.organizationId);
          const orgs =
            orgIds.length > 0 ? await orgCol.find({ id: { $in: orgIds } }).toArray() : [];
          const orgMap = new Map(orgs.map((o) => [o.id, stripMongoId(o) as Organization]));
          return mems
            .map((m) => {
              const org = orgMap.get(m.organizationId);
              if (!org) return null;
              return { ...(stripMongoId(m) as Membership), organization: org };
            })
            .filter((item): item is Membership & { organization: Organization } => item !== null);
        }
      );
      return rows ?? [];
    },

    async listByOrganization(
      organizationId: string
    ): Promise<Array<Membership & { user: Pick<User, 'id' | 'email' | 'firstName' | 'lastName' | 'status' | 'role'> }>> {
      const rows = await readWithFailover(
        'memberships.listByOrganization',
        'memberships',
        () =>
          prisma.membership.findMany({
            where: { organizationId },
            include: {
              user: {
                select: {
                  id: true,
                  email: true,
                  firstName: true,
                  lastName: true,
                  status: true,
                  role: true,
                },
              },
            },
            orderBy: { createdAt: 'asc' },
          }),
        async () => {
          const memCol = await getMongoCollection<Membership>('memberships');
          const userCol = await getMongoCollection<User>('users');
          if (!memCol || !userCol) return [];
          const mems = await memCol.find({ organizationId }).sort({ createdAt: 1 }).toArray();
          const userIds = mems.map((m) => m.userId);
          const users =
            userIds.length > 0 ? await userCol.find({ id: { $in: userIds } }).toArray() : [];
          const userMap = new Map(users.map((u) => [u.id, stripMongoId(u) as User]));
          return mems
            .map((m) => {
              const user = userMap.get(m.userId);
              if (!user) return null;
              return {
                ...(stripMongoId(m) as Membership),
                user: {
                  id: user.id,
                  email: user.email,
                  firstName: user.firstName,
                  lastName: user.lastName,
                  status: user.status,
                  role: user.role,
                },
              };
            })
            .filter(
              (
                item
              ): item is Membership & {
                user: Pick<User, 'id' | 'email' | 'firstName' | 'lastName' | 'status' | 'role'>;
              } => item !== null
            );
        }
      );
      return rows ?? [];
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
          return stripMongoId(await col.findOne({ clientId })) as OAuthClient | null;
        }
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
          const docs = await col.find({ organizationId }).sort({ createdAt: 1 }).toArray();
          return docs.map((d) => stripMongoId(d) as OAuthClient);
        }
      );
      return rows ?? [];
    },

    async findByOwnerUserId(ownerUserId: string): Promise<OAuthClient[]> {
      const rows = await readWithFailover(
        'oauthClients.findByOwnerUserId',
        'oauth_clients',
        () =>
          prisma.oAuthClient.findMany({
            where: { ownerUserId, organizationId: null },
            orderBy: { createdAt: 'desc' },
          }),
        async () => {
          const col = await getMongoCollection<OAuthClient>('oauth_clients');
          if (!col) return [];
          const docs = await col
            .find({ ownerUserId, organizationId: null })
            .sort({ createdAt: -1 })
            .toArray();
          return docs.map((d) => stripMongoId(d) as OAuthClient);
        }
      );
      return rows ?? [];
    },

    async upsert(client: OAuthClient): Promise<OAuthClient> {
      if (shouldTryPostgres()) {
        const start = Date.now();
        try {
          const saved = await withTimeout(
            prisma.oAuthClient.upsert({
              where: { clientId: client.clientId },
              create: client,
              update: {
                name: client.name,
                clientType: client.clientType,
                clientSecretHash: client.clientSecretHash,
                redirectUris: client.redirectUris,
                allowedScopes: client.allowedScopes,
                isActive: client.isActive,
                isFirstParty: client.isFirstParty,
                organizationId: client.organizationId,
                ownerUserId: client.ownerUserId,
              },
            }),
            writeTimeoutMs,
            'Postgres oauthClients.upsert'
          );
          markPostgresHealth(true, Date.now() - start);
          void mirrorToMongo('oauth_clients', saved, 'clientId');
          return saved;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'oauthClients.upsert');
        }
      }

      const col = await getMongoCollection<OAuthClient>('oauth_clients');
      if (!col) throw new Error('Both PostgreSQL and MongoDB are unavailable.');
      await col.updateOne({ clientId: client.clientId }, { $set: client }, { upsert: true });
      recordPendingSync(
        'oauth_clients',
        client.clientId,
        'upsert',
        client as unknown as Record<string, unknown>
      );
      return client;
    },
  },

  oauthConsents: {
    async findByUserAndClient(userId: string, clientId: string): Promise<OAuthConsent | null> {
      return readWithFailover(
        'oauthConsents.findByUserAndClient',
        'oauth_consents',
        () =>
          prisma.oAuthConsent.findUnique({
            where: { userId_clientId: { userId, clientId } },
          }),
        async () => {
          const col = await getMongoCollection<OAuthConsent>('oauth_consents');
          if (!col) return null;
          return stripMongoId(await col.findOne({ userId, clientId })) as OAuthConsent | null;
        }
      );
    },

    async upsert(userId: string, clientId: string, scopes: string[]): Promise<OAuthConsent> {
      const now = new Date();
      const doc: OAuthConsent = {
        id: crypto.randomUUID(),
        userId,
        clientId,
        scopes,
        createdAt: now,
        updatedAt: now,
        revokedAt: null,
      };

      if (shouldTryPostgres()) {
        const start = Date.now();
        try {
          const saved = await withTimeout(
            prisma.oAuthConsent.upsert({
              where: { userId_clientId: { userId, clientId } },
              create: doc,
              update: { scopes, revokedAt: null },
            }),
            writeTimeoutMs,
            'Postgres oauthConsents.upsert'
          );
          markPostgresHealth(true, Date.now() - start);
          void mirrorToMongo('oauth_consents', saved);
          return saved;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'oauthConsents.upsert');
        }
      }

      const col = await getMongoCollection<OAuthConsent>('oauth_consents');
      if (!col) throw new Error('Both PostgreSQL and MongoDB are unavailable.');
      await col.updateOne(
        { userId, clientId },
        {
          $set: { scopes, revokedAt: null, updatedAt: now },
          $setOnInsert: { id: doc.id, userId, clientId, createdAt: now },
        },
        { upsert: true }
      );
      const saved = stripMongoId(await col.findOne({ userId, clientId })) as OAuthConsent;
      recordPendingSync('oauth_consents', saved.id, 'upsert', saved as unknown as Record<string, unknown>);
      return saved;
    },

    async listWithClientForUser(
      userId: string
    ): Promise<Array<OAuthConsent & { client: OAuthClient | null }>> {
      const rows = await readWithFailover(
        'oauthConsents.listWithClientForUser',
        'oauth_consents',
        async () =>
          prisma.oAuthConsent.findMany({
            where: { userId, revokedAt: null },
            include: { client: true },
            orderBy: { updatedAt: 'desc' },
          }),
        async () => {
          const consentsCol = await getMongoCollection<OAuthConsent>('oauth_consents');
          const clientsCol = await getMongoCollection<OAuthClient>('oauth_clients');
          if (!consentsCol) return [];
          const consents = await consentsCol
            .find({ userId, revokedAt: null })
            .sort({ updatedAt: -1 })
            .toArray();
          const clientIds = consents.map((c) => c.clientId);
          const clients =
            clientsCol && clientIds.length > 0
              ? await clientsCol.find({ clientId: { $in: clientIds } }).toArray()
              : [];
          const clientMap = new Map(clients.map((cl) => [cl.clientId, stripMongoId(cl) as OAuthClient]));
          return consents.map((c) => ({
            ...(stripMongoId(c) as OAuthConsent),
            client: clientMap.get(c.clientId) ?? null,
          }));
        }
      );
      return rows ?? [];
    },

    async deleteAndRevokeTokens(userId: string, clientId: string): Promise<boolean> {
      const revokedAt = new Date();
      let handledByPg = false;

      if (shouldTryPostgres()) {
        const start = Date.now();
        try {
          await withTimeout(
            prisma.$transaction([
              prisma.oAuthRefreshToken.updateMany({
                where: { userId, clientId, revokedAt: null },
                data: { revokedAt },
              }),
              prisma.oAuthConsent.deleteMany({
                where: { userId, clientId },
              }),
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
        if (refreshCol) {
          await refreshCol.updateMany(
            { userId, clientId, revokedAt: null },
            { $set: { revokedAt } }
          );
        }
        if (consentsCol) {
          await consentsCol.deleteMany({ userId, clientId });
        }
      })();

      if (handledByPg) {
        void mongoWork;
      } else {
        await mongoWork;
        recordPendingSync('oauth_consents', `${userId}:${clientId}`, 'delete');
      }

      return true;
    },
  },

  oauthCodes: {
    async create(data: {
      codeHash: string;
      clientId: string;
      userId: string;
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
        userId: data.userId,
        redirectUri: data.redirectUri,
        codeChallenge: data.codeChallenge,
        codeChallengeMethod: data.codeChallengeMethod,
        scopes: data.scopes,
        nonce: data.nonce,
        expiresAt: data.expiresAt,
        usedAt: null,
        createdAt: new Date(),
      };

      if (shouldTryPostgres()) {
        const start = Date.now();
        try {
          const created = await withTimeout(
            prisma.oAuthAuthorizationCode.create({ data: doc }),
            writeTimeoutMs,
            'Postgres oauthCodes.create'
          );
          markPostgresHealth(true, Date.now() - start);
          void mirrorToMongo('oauth_authorization_codes', created);
          return created;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'oauthCodes.create');
        }
      }

      const col = await getMongoCollection<OAuthAuthorizationCode>('oauth_authorization_codes');
      if (!col) throw new Error('Both PostgreSQL and MongoDB are unavailable.');
      await col.insertOne(doc);
      recordPendingSync(
        'oauth_authorization_codes',
        doc.id,
        'upsert',
        doc as unknown as Record<string, unknown>
      );
      return doc;
    },

    async findByCodeHashWithUser(
      codeHash: string
    ): Promise<(OAuthAuthorizationCode & { user: User }) | null> {
      return readWithFailover(
        'oauthCodes.findByCodeHashWithUser',
        'oauth_authorization_codes',
        () =>
          prisma.oAuthAuthorizationCode.findUnique({
            where: { codeHash },
            include: { user: true },
          }),
        async () => {
          const codesCol = await getMongoCollection<OAuthAuthorizationCode>(
            'oauth_authorization_codes'
          );
          const usersCol = await getMongoCollection<User>('users');
          if (!codesCol || !usersCol) return null;
          const codeDoc = stripMongoId(
            await codesCol.findOne({ codeHash })
          ) as OAuthAuthorizationCode | null;
          if (!codeDoc) return null;
          const user = stripMongoId(await usersCol.findOne({ id: codeDoc.userId })) as User | null;
          if (!user) return null;
          return { ...codeDoc, user };
        }
      );
    },

    async markUsed(id: string): Promise<void> {
      const usedAt = new Date();
      let handledByPg = false;

      if (shouldTryPostgres()) {
        const start = Date.now();
        try {
          const res = await withTimeout(
            prisma.oAuthAuthorizationCode.updateMany({
              where: { id },
              data: { usedAt },
            }),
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
        if (col) await col.updateOne({ id }, { $set: { usedAt } });
      })();

      if (handledByPg) {
        trackMirror(mongoWork);
      } else {
        await mongoWork;
        recordPendingSync('oauth_authorization_codes', id, 'upsert', { usedAt });
      }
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
            prisma.emailVerificationToken.updateMany({
              where: { userId, usedAt: null },
              data: { usedAt: now },
            }),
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
              const col = await getMongoCollection<EmailVerificationToken>(
                'email_verification_tokens'
              );
              if (col) {
                await col.updateMany({ userId, usedAt: null }, { $set: { usedAt: now } });
                await col.updateOne({ id: created.id }, { $set: created }, { upsert: true });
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
      await col.updateMany({ userId, usedAt: null }, { $set: { usedAt: now } });
      await col.insertOne(doc);
      recordPendingSync(
        'email_verification_tokens',
        doc.id,
        'upsert',
        doc as unknown as Record<string, unknown>
      );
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
          return prisma.emailVerificationToken.findUnique({
            where: { tokenHash },
            include: { user: true },
          });
        },
        async () => {
          const col = await getMongoCollection<EmailVerificationToken>('email_verification_tokens');
          const usersCol = await getMongoCollection<User>('users');
          if (!col || !usersCol) return null;
          let rec: EmailVerificationToken | null = null;
          if (isOtp) {
            rec = stripMongoId(
              await col.findOne({ otpCode: identifier, usedAt: null }, { sort: { createdAt: -1 } })
            ) as EmailVerificationToken | null;
            if (!rec) {
              rec = stripMongoId(
                await col.findOne({ otpCode: identifier }, { sort: { createdAt: -1 } })
              ) as EmailVerificationToken | null;
            }
          } else {
            rec = stripMongoId(await col.findOne({ tokenHash })) as EmailVerificationToken | null;
          }
          if (!rec) return null;
          const user = stripMongoId(await usersCol.findOne({ id: rec.userId })) as User | null;
          if (!user) return null;
          return { ...rec, user };
        }
      );
    },

    async markUsedAndVerifyUser(tokenId: string, userId: string): Promise<void> {
      const now = new Date();
      let handledByPg = false;

      if (shouldTryPostgres() && !pendingSyncMap.has(`users:${userId}`)) {
        const start = Date.now();
        try {
          await withTimeout(
            prisma.$transaction([
              prisma.emailVerificationToken.update({
                where: { id: tokenId },
                data: { usedAt: now },
              }),
              prisma.user.update({
                where: { id: userId },
                data: { emailVerified: true, emailVerifiedAt: now },
              }),
            ]),
            writeTimeoutMs,
            'Postgres verificationTokens.markUsedAndVerifyUser'
          );
          markPostgresHealth(true, Date.now() - start);
          handledByPg = true;
        } catch (err) {
          if (!isPostgresTransientError(err)) throw err;
          handlePostgresFailure(err, 'verificationTokens.markUsedAndVerifyUser');
        }
      }

      const mongoWork = (async () => {
        const col = await getMongoCollection<EmailVerificationToken>('email_verification_tokens');
        const usersCol = await getMongoCollection<User>('users');
        if (col) await col.updateOne({ id: tokenId }, { $set: { usedAt: now } });
        if (usersCol) {
          await usersCol.updateOne(
            { id: userId },
            { $set: { emailVerified: true, emailVerifiedAt: now, updatedAt: now } }
          );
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
      const doc: AuditLogDoc = {
        ...entry,
        id: crypto.randomUUID(),
        timestamp: new Date(),
      };

      // Primary high-speed async write to MongoDB
      void (async () => {
        try {
          const col = await getMongoCollection<AuditLogDoc>('audit_logs');
          if (col) {
            await col.insertOne(doc);
            markMongoHealth(true);
          }
        } catch (err) {
          logger.warn('Async MongoDB audit log write failed', {
            action: doc.action,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      })();

      // Non-blocking mirror to Postgres when healthy
      if (shouldTryPostgres()) {
        void (async () => {
          try {
            await prisma.auditLog.create({
              data: {
                id: doc.id,
                timestamp: doc.timestamp,
                actorUserId: doc.actorUserId,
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
            // Do not fail or block request on audit log mirror errors
          }
        })();
      }

      return doc;
    },

    async findForUser(userId: string, limit = 20): Promise<AuditLogDoc[]> {
      // Query MongoDB first for speed, fallback to Postgres if Mongo unavailable/empty
      try {
        const col = await getMongoCollection<AuditLogDoc>('audit_logs');
        if (col) {
          const docs = await col
            .find({
              $or: [
                { actorUserId: userId },
                { resourceId: userId, resourceType: 'USER' },
              ],
            })
            .sort({ timestamp: -1 })
            .limit(limit)
            .toArray();
          if (docs.length > 0) {
            return docs.map((d) => stripMongoId(d) as AuditLogDoc);
          }
        }
      } catch {
        // Fallback to Postgres below
      }

      if (shouldTryPostgres()) {
        try {
          const pgLogs = await withTimeout(
            prisma.auditLog.findMany({
              where: {
                OR: [
                  { actorUserId: userId },
                  { resourceId: userId, resourceType: 'USER' },
                ],
              },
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

    async findRecentForUserAndClient(
      userId: string,
      clientId: string,
      limit = 5
    ): Promise<AuditLogDoc[]> {
      try {
        const col = await getMongoCollection<AuditLogDoc>('audit_logs');
        if (col) {
          const docs = await col
            .find({
              actorUserId: userId,
              resourceType: 'OAUTH_CLIENT',
              resourceId: clientId,
            })
            .sort({ timestamp: -1 })
            .limit(limit)
            .toArray();
          if (docs.length > 0) {
            return docs.map((d) => stripMongoId(d) as AuditLogDoc);
          }
        }
      } catch {
        // Fallback to Postgres
      }

      if (shouldTryPostgres()) {
        try {
          const pgLogs = await withTimeout(
            prisma.auditLog.findMany({
              where: {
                actorUserId: userId,
                resourceType: 'OAUTH_CLIENT',
                resourceId: clientId,
              },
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
          if (isPostgresTransientError(err)) {
            handlePostgresFailure(err, 'auditLogs.findRecentForUserAndClient');
          }
        }
      }

      return [];
    },
  },
};
