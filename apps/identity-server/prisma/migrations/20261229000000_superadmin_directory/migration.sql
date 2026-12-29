-- Non-destructive incremental migration for isolated Superadmin directory & sessions
-- Safe to run repeatedly on existing PostgreSQL databases.

DO $$
BEGIN
  CREATE TYPE "SuperAdminRole" AS ENUM ('VIEWER', 'MANAGER', 'SUPERADMIN');
EXCEPTION
  WHEN duplicate_object THEN null;
END
$$;

CREATE TABLE IF NOT EXISTS "superadmin_users" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "email" TEXT NOT NULL UNIQUE,
  "passwordHash" TEXT NOT NULL,
  "firstName" TEXT NOT NULL,
  "lastName" TEXT NOT NULL,
  "role" "SuperAdminRole" NOT NULL DEFAULT 'VIEWER',
  "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
  "createdById" TEXT REFERENCES "superadmin_users"("id") ON DELETE SET NULL,
  "lastLoginAt" TIMESTAMP(3),
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "superadmin_users_email_idx" ON "superadmin_users"("email");
CREATE INDEX IF NOT EXISTS "superadmin_users_role_idx" ON "superadmin_users"("role");
CREATE INDEX IF NOT EXISTS "superadmin_users_status_idx" ON "superadmin_users"("status");

CREATE TABLE IF NOT EXISTS "superadmin_sessions" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "superAdminId" TEXT NOT NULL REFERENCES "superadmin_users"("id") ON DELETE CASCADE,
  "tokenHash" TEXT NOT NULL UNIQUE,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "lastActiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  "ipAddress" TEXT,
  "userAgent" TEXT
);
CREATE INDEX IF NOT EXISTS "superadmin_sessions_superAdminId_idx" ON "superadmin_sessions"("superAdminId");
CREATE INDEX IF NOT EXISTS "superadmin_sessions_tokenHash_idx" ON "superadmin_sessions"("tokenHash");
CREATE INDEX IF NOT EXISTS "superadmin_sessions_expiresAt_idx" ON "superadmin_sessions"("expiresAt");

ALTER TABLE "audit_logs"
  ADD COLUMN IF NOT EXISTS "actorSuperAdminId" TEXT REFERENCES "superadmin_users"("id") ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS "audit_logs_actorSuperAdminId_idx" ON "audit_logs"("actorSuperAdminId");
