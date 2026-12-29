-- Non-destructive incremental migration for Application Access Mode, Waitlist, and SSO Connections
-- Safe to run repeatedly on existing PostgreSQL databases.

ALTER TABLE "application_authentication_configs"
  ADD COLUMN IF NOT EXISTS "accessMode" TEXT NOT NULL DEFAULT 'OPEN',
  ADD COLUMN IF NOT EXISTS "allowlistEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "allowlistIdentifiers" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE TABLE IF NOT EXISTS "application_sso_connections" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "applicationId" TEXT NOT NULL REFERENCES "applications"("id") ON DELETE CASCADE,
  "provider" TEXT NOT NULL,
  "type" TEXT NOT NULL DEFAULT 'SOCIAL',
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "useCustomCredentials" BOOLEAN NOT NULL DEFAULT false,
  "customClientId" TEXT,
  "customClientSecretEncrypted" TEXT,
  "customClientSecretMask" TEXT,
  "customAppName" TEXT,
  "allowedDomains" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "scopes" TEXT[] NOT NULL DEFAULT ARRAY['openid', 'https://www.googleapis.com/auth/userinfo.email', 'https://www.googleapis.com/auth/userinfo.profile']::TEXT[],
  "alwaysSelectAccount" BOOLEAN NOT NULL DEFAULT false,
  "linkEmailToExisting" BOOLEAN NOT NULL DEFAULT true,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "application_sso_connections_applicationId_provider_key"
  ON "application_sso_connections"("applicationId", "provider");
CREATE INDEX IF NOT EXISTS "application_sso_connections_applicationId_idx"
  ON "application_sso_connections"("applicationId");

CREATE TABLE IF NOT EXISTS "application_waitlist_entries" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "applicationId" TEXT NOT NULL REFERENCES "applications"("id") ON DELETE CASCADE,
  "email" TEXT NOT NULL,
  "firstName" TEXT,
  "lastName" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "application_waitlist_entries_applicationId_email_key"
  ON "application_waitlist_entries"("applicationId", "email");
CREATE INDEX IF NOT EXISTS "application_waitlist_entries_applicationId_idx"
  ON "application_waitlist_entries"("applicationId");
