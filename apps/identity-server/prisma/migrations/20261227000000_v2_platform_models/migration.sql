-- Non-destructive incremental migration for IdentityHub V2 models & columns
-- Safe to run repeatedly on existing PostgreSQL databases.

ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "username" TEXT,
  ADD COLUMN IF NOT EXISTS "googleId" TEXT,
  ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;

CREATE UNIQUE INDEX IF NOT EXISTS "users_username_key" ON "users"("username") WHERE "username" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "users_googleId_key" ON "users"("googleId") WHERE "googleId" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "users_username_idx" ON "users"("username");
CREATE INDEX IF NOT EXISTS "users_googleId_idx" ON "users"("googleId");

ALTER TABLE "login_otps"
  ADD COLUMN IF NOT EXISTS "attempts" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "organizations"
  ADD COLUMN IF NOT EXISTS "applicationId" TEXT,
  ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "memberships"
  ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "oauth_consents"
  ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "oauth_clients"
  ADD COLUMN IF NOT EXISTS "appname" TEXT,
  ADD COLUMN IF NOT EXISTS "logoutUris" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "applicationId" TEXT,
  ADD COLUMN IF NOT EXISTS "environmentId" TEXT,
  ADD COLUMN IF NOT EXISTS "ownerUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;

CREATE UNIQUE INDEX IF NOT EXISTS "oauth_clients_appname_key" ON "oauth_clients"("appname") WHERE "appname" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "oauth_clients_applicationId_idx" ON "oauth_clients"("applicationId");
CREATE INDEX IF NOT EXISTS "oauth_clients_ownerUserId_idx" ON "oauth_clients"("ownerUserId");
CREATE INDEX IF NOT EXISTS "oauth_clients_appname_idx" ON "oauth_clients"("appname");

CREATE TABLE IF NOT EXISTS "mfa_enrollments" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL UNIQUE REFERENCES "users"("id") ON DELETE CASCADE,
  "totpEnabled" BOOLEAN NOT NULL DEFAULT false,
  "secretEncrypted" TEXT,
  "pendingSecretEncrypted" TEXT,
  "recoveryCodeHashes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "verifiedAt" TIMESTAMP(3),
  "lastUsedStep" INTEGER,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "applications" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "ownerUserId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL UNIQUE,
  "applicationType" TEXT NOT NULL DEFAULT 'CONSUMER',
  "logoUrl" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "applications_ownerUserId_idx" ON "applications"("ownerUserId");

CREATE TABLE IF NOT EXISTS "application_environments" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "applicationId" TEXT NOT NULL REFERENCES "applications"("id") ON DELETE CASCADE,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "domain" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "application_environments_applicationId_name_key" UNIQUE ("applicationId", "name")
);

CREATE TABLE IF NOT EXISTS "application_authentication_configs" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "applicationId" TEXT NOT NULL UNIQUE REFERENCES "applications"("id") ON DELETE CASCADE,
  "identifiersEmail" BOOLEAN NOT NULL DEFAULT true,
  "identifiersUsername" BOOLEAN NOT NULL DEFAULT false,
  "methodPassword" BOOLEAN NOT NULL DEFAULT true,
  "methodEmailOtp" BOOLEAN NOT NULL DEFAULT true,
  "methodAuthenticator" BOOLEAN NOT NULL DEFAULT false,
  "methodGoogle" BOOLEAN NOT NULL DEFAULT false,
  "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
  "mfaRequired" BOOLEAN NOT NULL DEFAULT false,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "application_brandings" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "applicationId" TEXT UNIQUE REFERENCES "applications"("id") ON DELETE CASCADE,
  "organizationId" TEXT UNIQUE REFERENCES "organizations"("id") ON DELETE CASCADE,
  "appName" TEXT,
  "orgName" TEXT,
  "logoUrl" TEXT,
  "faviconUrl" TEXT,
  "primaryColor" TEXT NOT NULL DEFAULT '#6C47FF',
  "buttonColor" TEXT NOT NULL DEFAULT '#6C47FF',
  "cardTitle" TEXT,
  "cardSubtitle" TEXT,
  "backgroundColor" TEXT NOT NULL DEFAULT '#F6F6F6',
  "borderRadius" TEXT NOT NULL DEFAULT '12px',
  "enabledMethods" JSONB,
  "allowSignup" BOOLEAN NOT NULL DEFAULT true,
  "allowForgotPassword" BOOLEAN NOT NULL DEFAULT true,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "organization_invitations" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "organizationId" TEXT NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "email" TEXT NOT NULL,
  "role" "TenantRole" NOT NULL DEFAULT 'MEMBER',
  "department" TEXT,
  "allowedServices" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "tokenHash" TEXT NOT NULL UNIQUE,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "invitedByUserId" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "acceptedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "organization_invitations_organizationId_idx" ON "organization_invitations"("organizationId");
CREATE INDEX IF NOT EXISTS "organization_invitations_email_idx" ON "organization_invitations"("email");

CREATE TABLE IF NOT EXISTS "services" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "organizationId" TEXT NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "applicationId" TEXT REFERENCES "applications"("id") ON DELETE SET NULL,
  "oauthClientId" TEXT UNIQUE REFERENCES "oauth_clients"("clientId") ON DELETE SET NULL,
  "name" TEXT NOT NULL,
  "serviceKey" TEXT NOT NULL,
  "appname" TEXT NOT NULL UNIQUE,
  "appUrl" TEXT NOT NULL,
  "logoutUrl" TEXT,
  "logoUrl" TEXT,
  "accessPolicy" TEXT NOT NULL DEFAULT 'RBAC',
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "services_organizationId_serviceKey_key" UNIQUE ("organizationId", "serviceKey")
);
CREATE INDEX IF NOT EXISTS "services_organizationId_idx" ON "services"("organizationId");
CREATE INDEX IF NOT EXISTS "services_appname_idx" ON "services"("appname");

CREATE TABLE IF NOT EXISTS "service_accesses" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "serviceId" TEXT NOT NULL REFERENCES "services"("id") ON DELETE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "membershipId" TEXT REFERENCES "memberships"("id") ON DELETE SET NULL,
  "granted" BOOLEAN NOT NULL DEFAULT true,
  "grantedByUserId" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "service_accesses_serviceId_userId_key" UNIQUE ("serviceId", "userId")
);
CREATE INDEX IF NOT EXISTS "service_accesses_userId_idx" ON "service_accesses"("userId");

CREATE TABLE IF NOT EXISTS "application_credentials" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "clientId" TEXT NOT NULL REFERENCES "oauth_clients"("clientId") ON DELETE CASCADE,
  "environmentId" TEXT REFERENCES "application_environments"("id") ON DELETE SET NULL,
  "name" TEXT NOT NULL DEFAULT 'Primary Secret',
  "secretPrefix" TEXT NOT NULL,
  "secretMask" TEXT NOT NULL,
  "secretHash" TEXT NOT NULL UNIQUE,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "lastUsedAt" TIMESTAMP(3),
  "rotatedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "application_credentials_clientId_idx" ON "application_credentials"("clientId");

CREATE TABLE IF NOT EXISTS "application_sessions" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "clientId" TEXT NOT NULL REFERENCES "oauth_clients"("clientId") ON DELETE CASCADE,
  "applicationId" TEXT REFERENCES "applications"("id") ON DELETE SET NULL,
  "centralSessionId" TEXT,
  "deviceName" TEXT,
  "browser" TEXT,
  "os" TEXT,
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "lastActiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "application_sessions_userId_idx" ON "application_sessions"("userId");
CREATE INDEX IF NOT EXISTS "application_sessions_clientId_idx" ON "application_sessions"("clientId");
CREATE INDEX IF NOT EXISTS "application_sessions_centralSessionId_idx" ON "application_sessions"("centralSessionId");

CREATE TABLE IF NOT EXISTS "database_sync_queue" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "collection" TEXT NOT NULL,
  "recordKey" TEXT NOT NULL,
  "operation" TEXT NOT NULL,
  "payload" JSONB,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "errorMessage" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "syncedAt" TIMESTAMP(3)
);
CREATE INDEX IF NOT EXISTS "database_sync_queue_status_createdAt_idx" ON "database_sync_queue"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "database_sync_queue_collection_recordKey_idx" ON "database_sync_queue"("collection", "recordKey");
