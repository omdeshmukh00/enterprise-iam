import { MongoClient, Db, Collection, Document } from 'mongodb';
import { prisma } from '../config/database.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

export interface DbHealthStatus {
  healthy: boolean;
  configured: boolean;
  latencyMs: number | null;
  lastCheckedAt: string | null;
  error?: string;
}

let mongoClient: MongoClient | null = null;
let mongoConnectPromise: Promise<Db | null> | null = null;
let indexesInitialized = false;

let postgresHealthyState = true;
let mongoHealthyState = Boolean(process.env.MONGODB_URI || env.MONGODB_URI);

let lastPostgresCheck: DbHealthStatus = {
  healthy: true,
  configured: Boolean(process.env.DATABASE_URL || env.DATABASE_URL),
  latencyMs: null,
  lastCheckedAt: null,
};

let lastMongoCheck: DbHealthStatus = {
  healthy: Boolean(process.env.MONGODB_URI || env.MONGODB_URI),
  configured: Boolean(process.env.MONGODB_URI || env.MONGODB_URI),
  latencyMs: null,
  lastCheckedAt: null,
};

function getMongoUri(): string {
  return (process.env.MONGODB_URI || env.MONGODB_URI || '').trim();
}

export function isPostgresHealthy(): boolean {
  return postgresHealthyState;
}

export function isMongoHealthy(): boolean {
  return mongoHealthyState;
}

export function markPostgresHealth(healthy: boolean, latencyMs: number | null = null, error?: string) {
  postgresHealthyState = healthy;
  lastPostgresCheck = {
    healthy,
    configured: Boolean(process.env.DATABASE_URL || env.DATABASE_URL),
    latencyMs,
    lastCheckedAt: new Date().toISOString(),
    ...(error ? { error } : {}),
  };
}

export function markMongoHealth(healthy: boolean, latencyMs: number | null = null, error?: string) {
  mongoHealthyState = healthy;
  lastMongoCheck = {
    healthy,
    configured: Boolean(getMongoUri()),
    latencyMs,
    lastCheckedAt: new Date().toISOString(),
    ...(error ? { error } : {}),
  };
}

async function ensurePartialUniqueIndex(
  col: Collection<Document>,
  keys: Record<string, 1 | -1>,
  partialFilterExpression: Record<string, unknown>,
  legacyName: string
): Promise<void> {
  try {
    const existing = await col.indexes();
    const legacy = existing.find((i) => i.name === legacyName);
    if (legacy && !legacy.partialFilterExpression) {
      await col.dropIndex(legacyName);
    }
  } catch {
    // Index may not exist yet
  }
  await col.createIndex(keys, { unique: true, partialFilterExpression });
}

async function ensureMongoIndexes(db: Db): Promise<void> {
  if (indexesInitialized) return;
  indexesInitialized = true;

  try {
    await Promise.all([
      db.collection('users').createIndex({ id: 1 }, { unique: true }),
      db.collection('users').createIndex({ email: 1 }, { unique: true }),
      db.collection('sessions').createIndex({ id: 1 }, { unique: true }),
      db.collection('sessions').createIndex({ tokenHash: 1 }, { unique: true }),
      db.collection('sessions').createIndex({ userId: 1 }),
      db.collection('app_service_users').createIndex({ id: 1 }, { unique: true }),
      db.collection('app_service_users').createIndex({ applicationId: 1, email: 1 }, { unique: true }),
      db.collection('app_service_users').createIndex(
        { applicationId: 1, username: 1 },
        { unique: true, partialFilterExpression: { username: { $type: 'string' } } }
      ),
      db.collection('app_service_users').createIndex(
        { applicationId: 1, googleId: 1 },
        { unique: true, partialFilterExpression: { googleId: { $type: 'string' } } }
      ),
      db.collection('app_service_users').createIndex({ applicationId: 1 }),
      db.collection('app_service_sessions').createIndex({ id: 1 }, { unique: true }),
      db.collection('app_service_sessions').createIndex({ tokenHash: 1 }, { unique: true }),
      db.collection('app_service_sessions').createIndex({ appUserId: 1 }),
      db.collection('app_service_sessions').createIndex({ applicationId: 1 }),
      db.collection('app_service_password_reset_tokens').createIndex({ id: 1 }, { unique: true }),
      db.collection('app_service_password_reset_tokens').createIndex({ tokenHash: 1 }, { unique: true }),
      db.collection('superadmin_users').createIndex({ id: 1 }, { unique: true }),
      db.collection('superadmin_users').createIndex({ email: 1 }, { unique: true }),
      db.collection('superadmin_sessions').createIndex({ id: 1 }, { unique: true }),
      db.collection('superadmin_sessions').createIndex({ tokenHash: 1 }, { unique: true }),
      db.collection('superadmin_sessions').createIndex({ superAdminId: 1 }),
      db.collection('superadmin_password_reset_tokens').createIndex({ id: 1 }, { unique: true }),
      db.collection('superadmin_password_reset_tokens').createIndex({ tokenHash: 1 }, { unique: true }),
      db.collection('organizations').createIndex({ id: 1 }, { unique: true }),
      db.collection('organizations').createIndex({ slug: 1 }, { unique: true }),
      db.collection('memberships').createIndex({ id: 1 }, { unique: true }),
      db.collection('memberships').createIndex({ userId: 1, organizationId: 1 }, { unique: true }),
      db.collection('oauth_clients').createIndex({ id: 1 }, { unique: true }),
      db.collection('oauth_clients').createIndex({ clientId: 1 }, { unique: true }),
      db.collection('oauth_clients').createIndex({ organizationId: 1 }),
      db.collection('oauth_consents').createIndex({ id: 1 }, { unique: true }),
      ensurePartialUniqueIndex(
        db.collection('oauth_consents'),
        { userId: 1, clientId: 1 },
        { userId: { $type: 'string' } },
        'userId_1_clientId_1'
      ),
      db.collection('oauth_consents').createIndex(
        { appUserId: 1, clientId: 1 },
        { unique: true, partialFilterExpression: { appUserId: { $type: 'string' } } }
      ),
      db.collection('oauth_authorization_codes').createIndex({ codeHash: 1 }, { unique: true }),
      db.collection('oauth_refresh_tokens').createIndex({ tokenHash: 1 }, { unique: true }),
      db.collection('oauth_refresh_tokens').createIndex({ userId: 1, clientId: 1 }),
      db.collection('oauth_refresh_tokens').createIndex({ appUserId: 1, clientId: 1 }),
      db.collection('audit_logs').createIndex({ id: 1 }, { unique: true }),
      db.collection('audit_logs').createIndex({ actorUserId: 1, resourceId: 1, timestamp: -1 }),
      db.collection('audit_logs').createIndex({ actorAppUserId: 1, resourceId: 1, timestamp: -1 }),
      db.collection('applications').createIndex({ id: 1 }, { unique: true }),
      db.collection('applications').createIndex({ slug: 1 }, { unique: true }),
      db.collection('application_environments').createIndex({ id: 1 }, { unique: true }),
      db.collection('application_authentication_configs').createIndex({ applicationId: 1 }, { unique: true }),
      db.collection('application_brandings').createIndex({ id: 1 }, { unique: true }),
      db.collection('application_sso_connections').createIndex({ applicationId: 1, provider: 1 }, { unique: true }),
      db.collection('application_waitlist_entries').createIndex({ applicationId: 1, email: 1 }, { unique: true }),
      db.collection('services').createIndex({ id: 1 }, { unique: true }),
      db.collection('services').createIndex({ appname: 1 }, { unique: true }),
      ensurePartialUniqueIndex(
        db.collection('service_accesses'),
        { serviceId: 1, userId: 1 },
        { userId: { $type: 'string' } },
        'serviceId_1_userId_1'
      ),
      db.collection('service_accesses').createIndex(
        { serviceId: 1, appUserId: 1 },
        { unique: true, partialFilterExpression: { appUserId: { $type: 'string' } } }
      ),
      db.collection('application_credentials').createIndex({ id: 1 }, { unique: true }),
      db.collection('application_credentials').createIndex({ secretHash: 1 }, { unique: true }),
      db.collection('application_sessions').createIndex({ id: 1 }, { unique: true }),
      db.collection('application_sessions').createIndex({ userId: 1, clientId: 1 }),
      db.collection('application_sessions').createIndex({ appUserId: 1, clientId: 1 }),
      db.collection('mfa_enrollments').createIndex({ userId: 1 }, { unique: true }),
      db.collection('organization_invitations').createIndex({ id: 1 }, { unique: true }),
      db.collection('organization_invitations').createIndex({ tokenHash: 1 }, { unique: true }),
      db.collection('login_otps').createIndex({ id: 1 }, { unique: true }),
      db.collection('password_reset_tokens').createIndex({ tokenHash: 1 }, { unique: true }),
      db.collection('database_sync_queue').createIndex({ id: 1 }, { unique: true }),
      db.collection('database_sync_queue').createIndex({ status: 1, createdAt: 1 }),
    ]);
  } catch (err) {
    indexesInitialized = false;
    logger.warn('MongoDB index initialization warning', {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

/**
 * Returns a pooled MongoDB Db instance with automatic reconnection on failure.
 */
export async function getMongoDb(): Promise<Db | null> {
  const uri = getMongoUri();
  if (!uri) {
    markMongoHealth(false, null, 'MONGODB_URI not configured');
    return null;
  }

  if (mongoClient) {
    try {
      return mongoClient.db();
    } catch {
      mongoClient = null;
      mongoConnectPromise = null;
    }
  }

  if (!mongoConnectPromise) {
    mongoConnectPromise = (async () => {
      const start = Date.now();
      try {
        const client = new MongoClient(uri, {
          family: 4,
          maxPoolSize: 20,
          minPoolSize: 1,
          serverSelectionTimeoutMS: 12000,
          connectTimeoutMS: 10000,
          socketTimeoutMS: 15000,
          heartbeatFrequencyMS: 10000,
          retryWrites: true,
        });

        client.on('close', () => {
          mongoHealthyState = false;
          mongoClient = null;
        });
        client.on('topologyDescriptionChanged', (event) => {
          const hasWritable = Array.from(event.newDescription.servers.values()).some(
            (s) => s.type !== 'Unknown'
          );
          mongoHealthyState = hasWritable;
        });

        await client.connect();
        const db = client.db();
        mongoClient = client;
        markMongoHealth(true, Date.now() - start);
        void ensureMongoIndexes(db);
        return db;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        markMongoHealth(false, Date.now() - start, message);
        logger.warn('MongoDB connection failed', { error: message });
        mongoClient = null;
        return null;
      } finally {
        mongoConnectPromise = null;
      }
    })();
  }

  return mongoConnectPromise;
}

export async function getMongoCollection<T extends Document = Document>(
  name: string
): Promise<Collection<T> | null> {
  const db = await getMongoDb();
  if (!db) return null;
  return db.collection<T>(name);
}

/**
 * Live health check for PostgreSQL (Supabase/Prisma) with strict timeout.
 */
export async function checkPostgresHealth(timeoutMs = 2000): Promise<DbHealthStatus> {
  const start = Date.now();
  try {
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error(`PostgreSQL health check timed out after ${timeoutMs}ms`)), timeoutMs)
      ),
    ]);
    const latencyMs = Date.now() - start;
    markPostgresHealth(true, latencyMs);
    return lastPostgresCheck;
  } catch (err) {
    const latencyMs = Date.now() - start;
    const message = err instanceof Error ? err.message : String(err);
    markPostgresHealth(false, latencyMs, message);
    return lastPostgresCheck;
  }
}

/**
 * Live health check for MongoDB.
 */
export async function checkMongoHealth(timeoutMs = 2000): Promise<DbHealthStatus> {
  const uri = getMongoUri();
  if (!uri) {
    markMongoHealth(false, null, 'MONGODB_URI not configured');
    return lastMongoCheck;
  }

  const start = Date.now();
  try {
    const db = await getMongoDb();
    if (!db) {
      return lastMongoCheck;
    }

    await Promise.race([
      db.command({ ping: 1 }),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error(`MongoDB ping timed out after ${timeoutMs}ms`)), timeoutMs)
      ),
    ]);
    const latencyMs = Date.now() - start;
    markMongoHealth(true, latencyMs);
    return lastMongoCheck;
  } catch (err) {
    const latencyMs = Date.now() - start;
    const message = err instanceof Error ? err.message : String(err);
    markMongoHealth(false, latencyMs, message);
    mongoClient = null;
    return lastMongoCheck;
  }
}

export function mongoStr(value: string): string {
  if (typeof value !== 'string') {
    throw new TypeError('Expected string value for MongoDB query');
  }
  return String(value);
}

export function mongoEq(value: string): { $eq: string } {
  return { $eq: mongoStr(value) };
}

export function mongoIn(values: string[]): { $in: string[] } {
  return { $in: values.map((v) => mongoStr(v)) };
}

export function sanitizeMongoDoc<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date || Buffer.isBuffer(value)) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeMongoDoc(item)) as unknown as T;
  }
  const clean: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (key.startsWith('$') || key.includes('.')) {
      continue;
    }
    clean[key] = sanitizeMongoDoc(val);
  }
  return clean as T;
}

export function sanitizeMongoFilter(filter: Record<string, unknown>): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(filter)) {
    if (key.startsWith('$') || key.includes('.')) {
      continue;
    }
    if (typeof val === 'string') {
      safe[key] = { $eq: mongoStr(val) };
    } else if (val === null || typeof val === 'number' || typeof val === 'boolean' || val instanceof Date) {
      safe[key] = val;
    }
  }
  return safe;
}

export async function closeMongo(): Promise<void> {
  if (mongoClient) {
    try {
      await mongoClient.close();
    } catch {
      // Ignore close errors during shutdown
    } finally {
      mongoClient = null;
      mongoConnectPromise = null;
      indexesInitialized = false;
    }
  }
}
