-- Non-destructive migration: add persisted avatarUrl for Google & profile avatars across users and app_service_users
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "avatarUrl" TEXT;
ALTER TABLE "app_service_users" ADD COLUMN IF NOT EXISTS "avatarUrl" TEXT;
