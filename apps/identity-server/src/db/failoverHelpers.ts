import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import {
  getMongoCollection,
  isPostgresHealthy,
  markPostgresHealth,
  markMongoHealth,
  sanitizeMongoDoc,
  sanitizeMongoFilter,
} from './mongo.js';
import {
  PersistentSyncItem,
  buildSyncItem,
  isQueueHydrated,
  loadPendingSyncItemsFromDurableStore,
  persistSyncQueueItem,
  replayPersistentQueue,
  resetQueueHydrationFlag,
} from './syncManager.js';
import { ReadCache } from './readCache.js';

const TRANSIENT_PRISMA_CODES = new Set(['P1001', 'P1002', 'P1008', 'P1017', 'P2024']);

export function isForeignKeyError(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && (err as { code?: string }).code === 'P2003');
}

export let readTimeoutMs = env.DB_READ_TIMEOUT_MS || 5000;
export let writeTimeoutMs = env.DB_WRITE_TIMEOUT_MS || 8000;
let postgresRetryAfterMs = 0;
let lastBackgroundReplayAtMs = 0;
const POSTGRES_COOLDOWN_MS = 10_000;
const BACKGROUND_REPLAY_COOLDOWN_MS = 2500;

export const pendingSyncMap = new Map<string, PersistentSyncItem>();
export const pendingCollections = new Set<string>();
const inFlightMirrors = new Set<Promise<void>>();

export function setResilientTimeouts(options: { readMs?: number; writeMs?: number }) {
  if (typeof options.readMs === 'number') readTimeoutMs = options.readMs;
  if (typeof options.writeMs === 'number') writeTimeoutMs = options.writeMs;
}

export function resetPostgresCircuitBreaker() {
  postgresRetryAfterMs = 0;
  lastBackgroundReplayAtMs = 0;
  pendingSyncMap.clear();
  pendingCollections.clear();
  resetQueueHydrationFlag();
  ReadCache.clearAll();
  markPostgresHealth(true, null);
}

export function getPendingSyncQueue(): PersistentSyncItem[] {
  return Array.from(pendingSyncMap.values());
}

export function getPendingSyncCount(): number {
  return pendingSyncMap.size;
}

export async function ensureSyncQueueHydrated(): Promise<void> {
  if (isQueueHydrated()) return;
  const durableItems = await loadPendingSyncItemsFromDurableStore();
  for (const item of durableItems) {
    pendingCollections.add(item.collection);
    pendingSyncMap.set(`${item.collection}:${item.recordKey}`, item);
  }
}

export async function triggerSyncReplay(): Promise<{ replayed: number; failed: number; remaining: number }> {
  await ensureSyncQueueHydrated();
  const res = await replayPersistentQueue((collection, recordKey, syncedVersion, _outcome) => {
    const key = `${collection}:${recordKey}`;
    const current = pendingSyncMap.get(key);
    if (!current || (current.version ?? 1) <= syncedVersion) {
      pendingSyncMap.delete(key);
    }
  });
  ReadCache.clearAll();

  // Refresh pendingCollections based on remaining pending items
  pendingCollections.clear();
  for (const item of pendingSyncMap.values()) {
    pendingCollections.add(item.collection);
  }
  return res;
}

export function recordPendingSync(
  collection: string,
  recordKey: string,
  operation: 'upsert' | 'delete',
  payload?: Record<string, unknown>,
  version = 1
) {
  pendingCollections.add(collection);
  const item = buildSyncItem(collection, recordKey, operation, payload, version);
  pendingSyncMap.set(`${collection}:${recordKey}`, item);
  trackMirror(persistSyncQueueItem(item));
}

export async function flushInFlightMirrors(): Promise<void> {
  if (inFlightMirrors.size === 0) return;
  await Promise.allSettled(Array.from(inFlightMirrors));
}

export function trackMirror(promise: Promise<void>) {
  inFlightMirrors.add(promise);
  void promise.finally(() => {
    inFlightMirrors.delete(promise);
  });
}

export function stripMongoId<T extends Record<string, any>>(doc: T | null): Omit<T, '_id'> | null {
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
    msg.includes('econnreset') ||
    msg.includes('connectionreset') ||
    msg.includes('forcibly closed') ||
    msg.includes('10054') ||
    msg.includes('etimedout') ||
    msg.includes('server closed the connection') ||
    msg.includes('server has closed the connection') ||
    msg.includes('prisma client could not') ||
    anyErr.name === 'PrismaClientInitializationError' ||
    (anyErr.name === 'PrismaClientUnknownRequestError' && msg.includes('connection'))
  );
}

export async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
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

export function shouldTryPostgres(): boolean {
  if (!isPostgresHealthy() && Date.now() < postgresRetryAfterMs) {
    return false;
  }
  return true;
}

export function handlePostgresFailure(err: unknown, context: string) {
  const message = err instanceof Error ? err.message : String(err);
  postgresRetryAfterMs = Date.now() + POSTGRES_COOLDOWN_MS;
  ReadCache.clearAll();
  markPostgresHealth(false, null, message);
  logger.warn(`PostgreSQL unavailable in ${context}; failing over to MongoDB`, { error: message });
}

export async function readWithFailover<T>(
  context: string,
  collection: string,
  pgFn: () => Promise<T | null>,
  mongoFn: () => Promise<T | null>,
  cacheOpts?: { cacheKey?: string; ttlMs?: number }
): Promise<T | null> {
  if (cacheOpts?.cacheKey && ReadCache.isEnabled() && !pendingCollections.has(collection)) {
    const cached = ReadCache.get<T>(collection, cacheOpts.cacheKey);
    if (cached !== undefined) {
      return cached;
    }
  }

  await ensureSyncQueueHydrated();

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
      // Trigger non-blocking background replay when Postgres recovers and queue isn't empty
      if (pendingSyncMap.size > 0 && Date.now() - lastBackgroundReplayAtMs > BACKGROUND_REPLAY_COOLDOWN_MS) {
        lastBackgroundReplayAtMs = Date.now();
        void triggerSyncReplay();
      }
      if (result !== null) {
        if (cacheOpts?.cacheKey) {
          ReadCache.set(collection, cacheOpts.cacheKey, result, cacheOpts.ttlMs ?? 60_000);
        }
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
  const fallbackRes = await mongoFn();
  if (fallbackRes !== null && cacheOpts?.cacheKey && !pendingCollections.has(collection)) {
    ReadCache.set(collection, cacheOpts.cacheKey, fallbackRes, cacheOpts.ttlMs ?? 60_000);
  }
  return fallbackRes;
}

export function mirrorToMongo(collectionName: string, doc: Record<string, any>, uniqueField = 'id') {
  const p = (async () => {
    try {
      const col = await getMongoCollection(collectionName);
      if (!col) return;
      const safeDoc = sanitizeMongoDoc(doc);
      const safeFilter = sanitizeMongoFilter({ [uniqueField]: safeDoc[uniqueField] });
      await col.updateOne(
        safeFilter,
        { $set: safeDoc },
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

export async function writeEntityWithFailover<T extends Record<string, any>>(options: {
  context: string;
  collection: string;
  recordKey: string;
  uniqueField?: string;
  doc: T;
  pgWrite: () => Promise<T>;
  mongoFilter?: Record<string, unknown>;
  allowFkSkip?: boolean;
  parentPendingKeys?: Array<string | null | undefined>;
}): Promise<T> {
  const uniqueField = options.uniqueField || 'id';
  ReadCache.invalidateRelated(options.collection);

  const parentKeys = (options.parentPendingKeys ?? []).filter((k): k is string => Boolean(k));
  let hasPendingParent = parentKeys.some((k) => pendingSyncMap.has(k));

  if (hasPendingParent && shouldTryPostgres() && Date.now() - lastBackgroundReplayAtMs > 1000) {
    lastBackgroundReplayAtMs = Date.now();
    await triggerSyncReplay();
    hasPendingParent = parentKeys.some((k) => pendingSyncMap.has(k));
  }

  if (shouldTryPostgres() && !hasPendingParent) {
    const start = Date.now();
    try {
      const saved = await withTimeout(
        options.pgWrite(),
        writeTimeoutMs,
        `Postgres ${options.context}`
      );
      markPostgresHealth(true, Date.now() - start);
      mirrorToMongo(options.collection, saved, uniqueField);
      return saved;
    } catch (err) {
      if (options.allowFkSkip && isForeignKeyError(err)) {
        // Parent row lives only in failover Mongo store right now
      } else if (!isPostgresTransientError(err)) {
        throw err;
      } else {
        handlePostgresFailure(err, options.context);
      }
    }
  }

  const col = await getMongoCollection<T>(options.collection);
  if (!col) throw new Error('Both PostgreSQL and MongoDB are unavailable.');
  const safeDoc = sanitizeMongoDoc(options.doc);
  const rawFilter = options.mongoFilter || { [uniqueField]: safeDoc[uniqueField] };
  const safeFilter = sanitizeMongoFilter(rawFilter);
  await col.updateOne(safeFilter as any, { $set: safeDoc as any }, { upsert: true });
  const version = typeof options.doc.version === 'number' ? options.doc.version : 1;
  recordPendingSync(
    options.collection,
    options.recordKey,
    'upsert',
    options.doc as Record<string, unknown>,
    version
  );
  return options.doc;
}
