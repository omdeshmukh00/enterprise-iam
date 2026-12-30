-- Non-destructive incremental migration for isolated AppServices Users directory
-- Separates downstream application / portal authentication from IdentityHub Dashboard users.

CREATE TABLE IF NOT EXISTS "app_service_users" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "applicationId" TEXT NOT NULL REFERENCES "applications"("id") ON DELETE CASCADE,
  "organizationId" TEXT,
  "email" TEXT NOT NULL,
  "username" TEXT,
  "googleId" TEXT,
  "passwordHash" TEXT NOT NULL,
  "firstName" TEXT NOT NULL,
  "lastName" TEXT NOT NULL,
  "role" "TenantRole" NOT NULL DEFAULT 'MEMBER',
  "department" TEXT,
  "allowedServices" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
  "emailVerified" BOOLEAN NOT NULL DEFAULT false,
  "emailVerifiedAt" TIMESTAMP(3),
  "totpEnabled" BOOLEAN NOT NULL DEFAULT false,
  "totpSecretEncrypted" TEXT,
  "totpPendingSecretEncrypted" TEXT,
  "totpVerifiedAt" TIMESTAMP(3),
  "totpLastUsedStep" INTEGER,
  "recoveryCodeHashes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "lastLoginAt" TIMESTAMP(3),
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "app_service_users_applicationId_email_key"
  ON "app_service_users"("applicationId", "email");
CREATE UNIQUE INDEX IF NOT EXISTS "app_service_users_applicationId_username_key"
  ON "app_service_users"("applicationId", "username");
CREATE UNIQUE INDEX IF NOT EXISTS "app_service_users_applicationId_googleId_key"
  ON "app_service_users"("applicationId", "googleId");
CREATE INDEX IF NOT EXISTS "app_service_users_applicationId_idx" ON "app_service_users"("applicationId");
CREATE INDEX IF NOT EXISTS "app_service_users_organizationId_idx" ON "app_service_users"("organizationId");
CREATE INDEX IF NOT EXISTS "app_service_users_email_idx" ON "app_service_users"("email");
CREATE INDEX IF NOT EXISTS "app_service_users_status_idx" ON "app_service_users"("status");

CREATE TABLE IF NOT EXISTS "app_service_sessions" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "appUserId" TEXT NOT NULL REFERENCES "app_service_users"("id") ON DELETE CASCADE,
  "applicationId" TEXT NOT NULL REFERENCES "applications"("id") ON DELETE CASCADE,
  "tokenHash" TEXT NOT NULL UNIQUE,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "lastActiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  "ipAddress" TEXT,
  "userAgent" TEXT
);

CREATE INDEX IF NOT EXISTS "app_service_sessions_appUserId_idx" ON "app_service_sessions"("appUserId");
CREATE INDEX IF NOT EXISTS "app_service_sessions_applicationId_idx" ON "app_service_sessions"("applicationId");
CREATE INDEX IF NOT EXISTS "app_service_sessions_tokenHash_idx" ON "app_service_sessions"("tokenHash");
CREATE INDEX IF NOT EXISTS "app_service_sessions_expiresAt_idx" ON "app_service_sessions"("expiresAt");

CREATE TABLE IF NOT EXISTS "app_service_password_reset_tokens" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "appUserId" TEXT NOT NULL REFERENCES "app_service_users"("id") ON DELETE CASCADE,
  "tokenHash" TEXT NOT NULL UNIQUE,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "app_service_password_reset_tokens_appUserId_idx"
  ON "app_service_password_reset_tokens"("appUserId");
CREATE INDEX IF NOT EXISTS "app_service_password_reset_tokens_tokenHash_idx"
  ON "app_service_password_reset_tokens"("tokenHash");

ALTER TABLE "service_accesses"
  ALTER COLUMN "userId" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "appUserId" TEXT REFERENCES "app_service_users"("id") ON DELETE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS "service_accesses_serviceId_appUserId_key"
  ON "service_accesses"("serviceId", "appUserId");
CREATE INDEX IF NOT EXISTS "service_accesses_appUserId_idx" ON "service_accesses"("appUserId");

ALTER TABLE "application_sessions"
  ALTER COLUMN "userId" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "appUserId" TEXT REFERENCES "app_service_users"("id") ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS "application_sessions_appUserId_idx" ON "application_sessions"("appUserId");

ALTER TABLE "oauth_authorization_codes"
  ALTER COLUMN "userId" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "appUserId" TEXT REFERENCES "app_service_users"("id") ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS "oauth_authorization_codes_appUserId_idx"
  ON "oauth_authorization_codes"("appUserId");

ALTER TABLE "oauth_consents"
  ALTER COLUMN "userId" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "appUserId" TEXT REFERENCES "app_service_users"("id") ON DELETE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS "oauth_consents_appUserId_clientId_key"
  ON "oauth_consents"("appUserId", "clientId");
CREATE INDEX IF NOT EXISTS "oauth_consents_appUserId_idx" ON "oauth_consents"("appUserId");

ALTER TABLE "oauth_refresh_tokens"
  ALTER COLUMN "userId" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "appUserId" TEXT REFERENCES "app_service_users"("id") ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS "oauth_refresh_tokens_appUserId_idx" ON "oauth_refresh_tokens"("appUserId");

ALTER TABLE "audit_logs"
  ADD COLUMN IF NOT EXISTS "actorAppUserId" TEXT REFERENCES "app_service_users"("id") ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS "audit_logs_actorAppUserId_idx" ON "audit_logs"("actorAppUserId");
