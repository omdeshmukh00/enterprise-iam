# Dual-Database Resilience & Failover Architecture

IdentityHub uses PostgreSQL (Supabase) as primary storage paired with MongoDB Atlas for failover resilience when free-tier Supabase instances pause or suffer latency spikes.

## Architecture Principles

1. **Primary Mode (PostgreSQL Connected)**: Writes execute against PostgreSQL with bounded timeouts (`DB_WRITE_TIMEOUT_MS`) and mirror asynchronously (`trackMirror`) to MongoDB collections.
2. **Failure Detection & Circuit Breaker (`failoverHelpers.ts`)**: Transient Prisma errors (`P1001`, `P1002`, `P1008`, `P1017`, `P2024`, or `DB_TIMEOUT`) trip the circuit breaker cooldown window (`10s`) and transition reads/writes to MongoDB.
3. **Persistent Synchronization Queue (`DatabaseSyncQueue`)**: Every write or revocation performed during failover writes a durable `PENDING` record to MongoDB `database_sync_queue` (with `.sync-queue.fallback.json` local fallback). In-memory-only queues are never relied on alone.
4. **Conflict Resolution & Tombstone Preservation (`syncManager.ts`)**:
   - Topological replay creates parent rows (`users`, `organizations`, `applications`) before child rows (`memberships`, `sessions`, `oauth_consents`).
   - Suspended user status, revoked tokens/sessions, and used authorization codes (`usedAt` / `revokedAt`) are preserved monotonically so stale records never un-revoke access.
   - True orphaned child records whose parent no longer exists (`P2003`/`P2025`) mark `CONFLICT` so live queries are never poisoned.
5. **Recovery Replay**: When PostgreSQL recovers (`/api/health` or explicit `POST /admin/database/sync`), `replayPersistentQueue()` deterministically replays `PENDING` operations and updates `lastSyncAt`.

## Health Monitoring Endpoint

`GET /api/health` performs active probes on both PostgreSQL and MongoDB and reports:

- `currentPrimary` (`postgresql` or `mongodb`)
- `failoverMode` (`true` / `false`)
- `pendingSyncCount`
- `lastSyncAt`
- Per-database `healthy`, `configured`, `latencyMs`, and `error`
