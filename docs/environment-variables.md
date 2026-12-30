# Environment Variables Reference

Each application includes an `.env.example` template. Never commit live secrets or `.env` files to source control.

## `apps/identity-server/.env`

| Variable | Description |
|----------|-------------|
| `PORT` | Server port (`5000`) |
| `DATABASE_URL` | PostgreSQL pooled connection URI (Supabase `:6543`) |
| `DIRECT_URL` | Direct PostgreSQL URI (`:5432`) for CLI tooling |
| `MONGODB_URI` | MongoDB failover store URI |
| `DB_READ_TIMEOUT_MS` | Primary Postgres read timeout before MongoDB failover (`5000`) |
| `DB_WRITE_TIMEOUT_MS` | Primary Postgres write timeout before MongoDB failover (`8000`) |
| `JWT_PRIVATE_KEY` / `JWT_PUBLIC_KEY` | RS256 signing keypair (PEM or base64 variants) |
| `APP_ENCRYPTION_KEY` | AES-256-GCM encryption key for TOTP secrets at rest |
| `FRONTEND_URL` | Public Web Auth URL (`http://localhost:3001`) |
| `ADMIN_CONSOLE_URL` | Platform Admin Console URL (`http://localhost:3000`) |
| `DASHBOARD_URL` | Developer Dashboard URL (`http://localhost:3002`) |
| `CORS_ALLOWED_ORIGINS` | Allowed browser origins (`3000,3001,3002,5173,5174,5175,5176`) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | SMTP email transport credentials |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | Optional Google upstream OAuth credentials |

## Downstream Portal Apps (`apps/portal-1/.env` & `apps/portal-2/.env`)

- `PORT`: `5173` (`portal-1`) or `5174` (`portal-2`).
- `IAM_SECRET_KEY`: Server-only secret key (`ih_sk_test_...`).
- `IAM_IDENTITY_URL`: `http://localhost:5000/oauth/authorize?appname=<APPNAME>`

## Next.js Frontends (`3000`, `3001`, `3002`)

- `IDENTITY_SERVER_URL`: Backend rewrite proxy target (`http://localhost:5000`)
- `NEXT_PUBLIC_WEB_URL`, `NEXT_PUBLIC_DASHBOARD_URL`, `NEXT_PUBLIC_ADMIN_URL`
