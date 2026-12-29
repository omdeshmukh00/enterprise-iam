# Deployment Guide

## Production Preparation Checklist

1. **Databases**:
   - Provision managed PostgreSQL (`DATABASE_URL` + `DIRECT_URL`) and run non-destructive `pnpm db:migrate`.
   - Provision MongoDB Atlas failover cluster (`MONGODB_URI`) ensuring TLS + IP/private network allowlisting.
2. **Cryptographic Keys**:
   - Set distinct 256-bit `APP_ENCRYPTION_KEY`, `CSRF_SECRET`, `SECURITY_SECRET`, and an RS256 keypair (`JWT_PRIVATE_KEY` / `JWT_PUBLIC_KEY`).
3. **Origin & Cookie Isolation**:
   - Set `COOKIE_SECURE=true`, HTTPS origins (`FRONTEND_URL`, `ADMIN_CONSOLE_URL`, `DASHBOARD_URL`), and strict `CORS_ALLOWED_ORIGINS`.
   - Use isolated origins/subdomains in production so application-specific session cookies never bleed across services.
4. **Upstream OAuth & SMTP**:
   - Keep `DEV_LOG_AUTH_OTP=false` and `ALLOW_MOCK_GOOGLE_OAUTH=false`.
   - Configure production SMTP credentials and verified Google OAuth callback URIs.

## Build & Start Commands

```bash
pnpm install
pnpm db:generate
pnpm db:migrate
pnpm typecheck
pnpm build
```

Run `apps/identity-server` with `node dist/server.js` and each Next.js frontend with `next start -p <PORT>`.
