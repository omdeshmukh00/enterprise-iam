-- Non-destructive incremental migration for Superadmin TOTP MFA & password resets
-- Safe to run repeatedly on existing PostgreSQL databases.

ALTER TABLE "superadmin_users"
  ADD COLUMN IF NOT EXISTS "totpEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "totpSecretEncrypted" TEXT,
  ADD COLUMN IF NOT EXISTS "totpPendingSecretEncrypted" TEXT,
  ADD COLUMN IF NOT EXISTS "totpVerifiedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "totpLastUsedStep" INTEGER,
  ADD COLUMN IF NOT EXISTS "recoveryCodeHashes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE TABLE IF NOT EXISTS "superadmin_password_reset_tokens" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "superAdminId" TEXT NOT NULL REFERENCES "superadmin_users"("id") ON DELETE CASCADE,
  "tokenHash" TEXT NOT NULL UNIQUE,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "superadmin_password_reset_tokens_superAdminId_idx" ON "superadmin_password_reset_tokens"("superAdminId");
CREATE INDEX IF NOT EXISTS "superadmin_password_reset_tokens_tokenHash_idx" ON "superadmin_password_reset_tokens"("tokenHash");
