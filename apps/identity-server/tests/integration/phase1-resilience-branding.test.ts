import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import crypto from 'crypto';
import app from '../../src/app.js';
import { prisma } from '../../src/config/database.js';
import { getMongoDb } from '../../src/db/mongo.js';
import {
  ResilientStore,
  getPendingSyncCount,
  resetPostgresCircuitBreaker,
  setResilientTimeouts,
} from '../../src/db/resilientStore.js';
import { PasswordService } from '../../src/services/password.service.js';
import { generateCodeVerifier, generateCodeChallenge } from '../../src/crypto/pkce.js';
import { verifyJwt } from '../../src/crypto/jwt.js';
import { env } from '../../src/config/env.js';

describe('Phase 1 — Dual-DB Failover, White-Label Branding, Org SSO & Connected Apps', () => {
  const ts = Date.now();
  const orgSlug = `phase1-org-${ts}`;
  const orgId = crypto.randomUUID();
  const app1ClientId = `phase1-finance-${ts}`;
  const app2ClientId = `phase1-hr-${ts}`;
  const publicClientId = `phase1-public-${ts}`;
  const userEmail = `phase1_user_${ts}@example.com`;
  const userPassword = 'StrongPassword123!';
  let userId = '';

  beforeAll(async () => {
    const passwordHash = await PasswordService.hashPassword(userPassword);
    const now = new Date();
    const user = await ResilientStore.users.create({
      email: userEmail,
      passwordHash,
      firstName: 'Phase',
      lastName: 'One',
      role: 'USER',
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: now,
    });
    userId = user.id;

    const org = await ResilientStore.organizations.upsert({
      id: orgId,
      applicationId: null,
      name: 'Phase 1 Acme Org',
      slug: orgSlug,
      logoUrl: 'https://placehold.co/100x100/123456/ffffff?text=P1',
      primaryColor: '#123456',
      loginTitle: 'Welcome to Phase 1 Acme',
      requireMfa: true,
      isActive: true,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });

    await ResilientStore.memberships.upsert({
      id: crypto.randomUUID(),
      userId: user.id,
      organizationId: org.id,
      role: 'ADMIN',
      permissions: [],
      department: 'Finance',
      allowedServices: ['finance', 'hr'],
      version: 1,
      createdAt: now,
      updatedAt: now,
    });

    await ResilientStore.oauthClients.upsert({
      id: app1ClientId,
      clientId: app1ClientId,
      appname: null,
      name: 'Phase 1 Finance App',
      clientSecretHash: null,
      clientType: 'PUBLIC',
      redirectUris: ['http://localhost:4101/callback'],
      logoutUris: [],
      allowedScopes: ['openid', 'profile', 'email'],
      isActive: true,
      isFirstParty: true,
      organizationId: org.id,
      applicationId: null,
      environmentId: null,
      ownerUserId: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });

    await ResilientStore.oauthClients.upsert({
      id: app2ClientId,
      clientId: app2ClientId,
      appname: null,
      name: 'Phase 1 HR App',
      clientSecretHash: null,
      clientType: 'PUBLIC',
      redirectUris: ['http://localhost:4102/callback'],
      logoutUris: [],
      allowedScopes: ['openid', 'profile', 'email'],
      isActive: true,
      isFirstParty: true,
      organizationId: org.id,
      applicationId: null,
      environmentId: null,
      ownerUserId: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });

    await ResilientStore.oauthClients.upsert({
      id: publicClientId,
      clientId: publicClientId,
      appname: null,
      name: 'External Public App',
      clientSecretHash: null,
      clientType: 'PUBLIC',
      redirectUris: ['http://localhost:4103/callback'],
      logoutUris: [],
      allowedScopes: ['openid', 'profile', 'email'],
      isActive: true,
      isFirstParty: false,
      organizationId: null,
      applicationId: null,
      environmentId: null,
      ownerUserId: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
  }, 60000);

  afterAll(async () => {
    resetPostgresCircuitBreaker();
    setResilientTimeouts({ readMs: 5000, writeMs: 8000 });
    vi.restoreAllMocks();

    const db = await getMongoDb();
    if (db) {
      await db.collection('users').deleteMany({ email: userEmail });
      await db.collection('sessions').deleteMany({ userId });
      await db.collection('organizations').deleteMany({ id: orgId });
      await db.collection('memberships').deleteMany({ organizationId: orgId });
      await db
        .collection('oauth_clients')
        .deleteMany({ clientId: { $in: [app1ClientId, app2ClientId, publicClientId] } });
      await db.collection('oauth_consents').deleteMany({ userId });
      await db.collection('audit_logs').deleteMany({ actorUserId: userId });
      await db.collection('database_sync_queue').deleteMany({ status: 'PENDING' });
    }

    try {
      await prisma.oAuthClient.deleteMany({
        where: { clientId: { in: [app1ClientId, app2ClientId, publicClientId] } },
      });
      await prisma.organization.deleteMany({ where: { id: orgId } });
      await prisma.user.deleteMany({ where: { id: userId } });
    } catch {
      // Ignore transient cleanup failure
    }
    await prisma.$disconnect();
  }, 30000);

  it('1. GET /api/health reports live status and latency for both postgres and mongodb', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.databases.postgres).toBeDefined();
    expect(typeof res.body.databases.postgres.healthy).toBe('boolean');
    expect(res.body.databases.mongodb).toBeDefined();
    expect(res.body.databases.mongodb.healthy).toBe(true);
    expect(typeof res.body.databases.mongodb.latencyMs).toBe('number');
  }, 30000);

  it('2. White-label branding lookup resolves by org slug, client_id, and default fallback', async () => {
    const bySlug = await request(app).get('/api/public/branding').query({ org: orgSlug });
    expect(bySlug.status).toBe(200);
    expect(bySlug.body.data.branding.isDefaultBranding).toBe(false);
    expect(bySlug.body.data.branding.primaryColor).toBe('#123456');
    expect(bySlug.body.data.branding.loginTitle).toBe('Welcome to Phase 1 Acme');
    expect(bySlug.body.data.branding.requireMfa).toBe(true);

    const byClient = await request(app).get('/api/public/branding').query({ client_id: app1ClientId });
    expect(byClient.status).toBe(200);
    expect(byClient.body.data.branding.slug).toBe(orgSlug);
    expect(byClient.body.data.branding.clientName).toBe('Phase 1 Finance App');

    const byPublicClient = await request(app)
      .get('/api/public/branding')
      .query({ client_id: publicClientId });
    expect(byPublicClient.status).toBe(200);
    expect(byPublicClient.body.data.branding.isDefaultBranding).toBe(true);
    expect(byPublicClient.body.data.branding.primaryColor).toBe('#6C47FF');
  }, 30000);

  it('3. /oauth/authorize redirects unauthenticated users to frontend /sso/login with org context', async () => {
    const verifier = generateCodeVerifier(43);
    const challenge = generateCodeChallenge(verifier);

    const res = await request(app).get('/oauth/authorize').query({
      client_id: app1ClientId,
      redirect_uri: 'http://localhost:4101/callback',
      response_type: 'code',
      scope: 'openid profile email',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state: 'st1',
    });

    expect(res.status).toBe(302);
    const target = new URL(res.headers.location);
    expect(target.pathname).toBe('/sso/login');
    expect(target.searchParams.get('client_id')).toBe(app1ClientId);
    expect(target.searchParams.get('org')).toBe(orgSlug);
    expect(target.searchParams.get('return_to')).toContain('/oauth/authorize');
  }, 30000);

  it('4. Auto-login across two org clients via central SSO cookie injects org & department claims', async () => {
    const loginRes = await request(app).post('/auth/login').send({
      email: userEmail,
      password: userPassword,
    });
    expect(loginRes.status).toBe(200);

    const ssoCookie = loginRes.headers['set-cookie'][0].split(';')[0];

    // App 1 (first-party Org A app) -> issues code immediately without consent redirect
    const v1 = generateCodeVerifier(43);
    const auth1 = await request(app)
      .get('/oauth/authorize')
      .set('Cookie', ssoCookie)
      .query({
        client_id: app1ClientId,
        redirect_uri: 'http://localhost:4101/callback',
        response_type: 'code',
        scope: 'openid profile email',
        code_challenge: generateCodeChallenge(v1),
        code_challenge_method: 'S256',
        state: 's1',
      });

    expect(auth1.status).toBe(302);
    const url1 = new URL(auth1.headers.location);
    expect(url1.origin).toBe('http://localhost:4101');
    const code1 = url1.searchParams.get('code')!;

    // App 2 (second first-party Org A app) -> reuses central SSO cookie seamlessly
    const v2 = generateCodeVerifier(43);
    const auth2 = await request(app)
      .get('/oauth/authorize')
      .set('Cookie', ssoCookie)
      .query({
        client_id: app2ClientId,
        redirect_uri: 'http://localhost:4102/callback',
        response_type: 'code',
        scope: 'openid profile email',
        code_challenge: generateCodeChallenge(v2),
        code_challenge_method: 'S256',
        state: 's2',
      });

    expect(auth2.status).toBe(302);
    const url2 = new URL(auth2.headers.location);
    expect(url2.origin).toBe('http://localhost:4102');
    const code2 = url2.searchParams.get('code')!;
    expect(code2).toBeDefined();

    // Exchange code1 for tokens and verify org_id, org_slug, org_role, department, allowed_services
    const tokRes = await request(app).post('/oauth/token').send({
      grant_type: 'authorization_code',
      client_id: app1ClientId,
      code: code1,
      redirect_uri: 'http://localhost:4101/callback',
      code_verifier: v1,
    });
    expect(tokRes.status).toBe(200);

    const idClaims = verifyJwt(tokRes.body.id_token, {
      issuer: env.APP_BASE_URL || 'http://localhost:5000',
      audience: app1ClientId,
    });
    expect(idClaims.org_id).toBe(orgId);
    expect(idClaims.org_slug).toBe(orgSlug);
    expect(idClaims.org_role).toBe('ADMIN');
    expect(idClaims.department).toBe('Finance');
    expect(idClaims.allowed_services).toEqual(['finance', 'hr']);

    const userinfoRes = await request(app)
      .get('/oidc/userinfo')
      .set('Authorization', `Bearer ${tokRes.body.access_token}`);
    expect(userinfoRes.status).toBe(200);
    expect(userinfoRes.body.org_slug).toBe(orgSlug);
    expect(userinfoRes.body.allowed_services).toEqual(['finance', 'hr']);
  }, 30000);

  it('5. GET /api/user/connected-apps lists apps with logs and DELETE revokes consent & tokens', async () => {
    const loginRes = await request(app).post('/auth/login').send({
      email: userEmail,
      password: userPassword,
    });
    const ssoCookie = loginRes.headers['set-cookie'][0].split(';')[0];

    const listRes = await request(app)
      .get('/api/user/connected-apps')
      .set('Cookie', ssoCookie);

    expect(listRes.status).toBe(200);
    expect(listRes.body.success).toBe(true);
    const connectedIds = listRes.body.data.apps.map((a: any) => a.clientId);
    expect(connectedIds).toContain(app1ClientId);
    expect(connectedIds).toContain(app2ClientId);

    const delRes = await request(app)
      .delete(`/api/user/connected-apps/${app1ClientId}`)
      .set('Cookie', ssoCookie)
      .set('X-IdentityHub-Client', 'true');
    expect(delRes.status).toBe(200);
    expect(delRes.body.success).toBe(true);

    const afterRes = await request(app)
      .get('/api/user/connected-apps')
      .set('Cookie', ssoCookie);
    const remainingIds = afterRes.body.data.apps.map((a: any) => a.clientId);
    expect(remainingIds).not.toContain(app1ClientId);
  }, 30000);

  it('6. Dual-DB failover: login, session lookup, and /oauth/authorize succeed via MongoDB when Prisma times out', async () => {
    setResilientTimeouts({ readMs: 120, writeMs: 150 });
    const hangForever = () => new Promise<never>(() => {});

    const userFindSpy = vi.spyOn(prisma.user, 'findUnique').mockImplementation(hangForever as any);
    const userUpdateSpy = vi.spyOn(prisma.user, 'update').mockImplementation(hangForever as any);
    const sessionCreateSpy = vi.spyOn(prisma.session, 'create').mockImplementation(hangForever as any);
    const sessionFindSpy = vi.spyOn(prisma.session, 'findUnique').mockImplementation(hangForever as any);

    try {
      // Login creates session in MongoDB and queues background sync
      const loginRes = await request(app).post('/auth/login').send({
        email: userEmail,
        password: userPassword,
      });
      expect(loginRes.status).toBe(200);
      expect(loginRes.body.success).toBe(true);
      expect(getPendingSyncCount()).toBeGreaterThan(0);

      const failoverCookie = loginRes.headers['set-cookie'][0].split(';')[0];

      // Session lookup via /auth/me works seamlessly from MongoDB
      const meRes = await request(app).get('/auth/me').set('Cookie', failoverCookie);
      expect(meRes.status).toBe(200);
      expect(meRes.body.data.user.email).toBe(userEmail);

      // /oauth/authorize succeeds via MongoDB failover
      const verifier = generateCodeVerifier(43);
      const authRes = await request(app)
        .get('/oauth/authorize')
        .set('Cookie', failoverCookie)
        .query({
          client_id: app2ClientId,
          redirect_uri: 'http://localhost:4102/callback',
          response_type: 'code',
          scope: 'openid profile email',
          code_challenge: generateCodeChallenge(verifier),
          code_challenge_method: 'S256',
          state: 'failover_ok',
        });

      expect(authRes.status).toBe(302);
      const redirectUrl = new URL(authRes.headers.location);
      expect(redirectUrl.origin).toBe('http://localhost:4102');
      expect(redirectUrl.searchParams.get('code')).toBeTruthy();
      expect(redirectUrl.searchParams.get('state')).toBe('failover_ok');
    } finally {
      userFindSpy.mockRestore();
      userUpdateSpy.mockRestore();
      sessionCreateSpy.mockRestore();
      sessionFindSpy.mockRestore();
      resetPostgresCircuitBreaker();
      setResilientTimeouts({ readMs: 5000, writeMs: 8000 });
      const db = await getMongoDb();
      if (db) {
        await db.collection('database_sync_queue').deleteMany({
          collection: { $in: ['users', 'sessions', 'oauth_consents', 'oauth_authorization_codes', 'application_sessions'] },
          status: 'PENDING',
        });
      }
    }
  }, 30000);
});
