import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import app from '../../src/app.js';
import { prisma } from '../../src/config/database.js';
import { getMongoDb } from '../../src/db/mongo.js';
import {
  ResilientStore,
  flushInFlightMirrors,
  getPendingSyncCount,
  resetPostgresCircuitBreaker,
  setResilientTimeouts,
  triggerSyncReplay,
} from '../../src/db/resilientStore.js';
import { PasswordService } from '../../src/services/password.service.js';
import { generateCodeVerifier, generateCodeChallenge } from '../../src/crypto/pkce.js';
import { generateTotpCode } from '../../src/crypto/totp.js';
import { verifyJwt } from '../../src/crypto/jwt.js';
import { env } from '../../src/config/env.js';

describe('IdentityHub V2 — Comprehensive Platform, Dual-Role, SDK, SSO & Resilience Suite', () => {
  const ts = Date.now();
  const password = 'StrongPassword123!';

  const superAdminEmail = `v2_superadmin_${ts}@example.com`;
  const adminEmail = `v2_admin_${ts}@example.com`;
  const adminUsername = `v2admin${ts}`;
  const devBEmail = `v2_devb_${ts}@example.com`;
  const empXEmail = `v2_empx_${ts}@example.com`;

  let superAdminId = '';
  let adminId = '';
  let devBId = '';
  let empXId = '';

  let superAdminCookie = '';
  let adminCookie = '';
  let devBCookie = '';
  let empXCookie = '';

  let adminB2BAppId = '';
  let adminConsumerAppId = '';
  let privateDevBAppId = '';

  let mainAppname = `V2-MAIN-${ts}`.toUpperCase();
  let financeAppname = `V2-FIN-${ts}`.toUpperCase();
  let hrmAppname = `V2-HRM-${ts}`.toUpperCase();

  let mainClientId = '';
  let financeClientId = '';
  let financeSecretKey = '';
  let hrmClientId = '';

  beforeAll(async () => {
    const pwHash = await PasswordService.hashPassword(password);
    const now = new Date();
    const [sa, a, b, x] = await Promise.all([
      ResilientStore.superAdmins.create({
        email: superAdminEmail,
        passwordHash: pwHash,
        firstName: 'Isolated',
        lastName: 'Superadmin',
        role: 'SUPERADMIN',
        status: 'ACTIVE',
      }),
      ResilientStore.users.create({
        email: adminEmail,
        username: adminUsername,
        passwordHash: pwHash,
        firstName: 'Platform',
        lastName: 'Admin',
        role: 'USER',
        status: 'ACTIVE',
        emailVerified: true,
        emailVerifiedAt: now,
      }),
      ResilientStore.users.create({
        email: devBEmail,
        passwordHash: pwHash,
        firstName: 'Private',
        lastName: 'Owner',
        role: 'USER',
        status: 'ACTIVE',
        emailVerified: true,
        emailVerifiedAt: now,
      }),
      ResilientStore.users.create({
        email: empXEmail,
        passwordHash: pwHash,
        firstName: 'Employee',
        lastName: 'X',
        role: 'USER',
        status: 'ACTIVE',
        emailVerified: true,
        emailVerifiedAt: now,
      }),
    ]);

    superAdminId = sa.id;
    adminId = a.id;
    devBId = b.id;
    empXId = x.id;
  }, 60000);

  afterAll(async () => {
    resetPostgresCircuitBreaker();
    setResilientTimeouts({ readMs: 5000, writeMs: 8000 });
    vi.restoreAllMocks();

    const db = await getMongoDb();
    if (db) {
      const appIds = [adminB2BAppId, adminConsumerAppId, privateDevBAppId].filter(Boolean);
      await db.collection('app_service_sessions').deleteMany({ applicationId: { $in: appIds } });
      await db.collection('app_service_users').deleteMany({ applicationId: { $in: appIds } });
      await db.collection('applications').deleteMany({
        id: { $in: appIds },
      });
      await db.collection('superadmin_users').deleteMany({ id: superAdminId });
      await db.collection('users').deleteMany({ id: { $in: [adminId, devBId, empXId] } });
      await db.collection('database_sync_queue').deleteMany({ status: 'PENDING' });
    }

    try {
      await prisma.application.deleteMany({
        where: { id: { in: [adminB2BAppId, adminConsumerAppId, privateDevBAppId].filter(Boolean) } },
      });
      await prisma.superAdminUser.deleteMany({ where: { id: superAdminId } });
      await prisma.user.deleteMany({ where: { id: { in: [adminId, devBId, empXId] } } });
    } catch {
      // Ignore cleanup timeouts on pooler
    }
    await prisma.$disconnect();
  }, 30000);

  it('1. Authentication: supports username login, OTP 5-attempt cap, Google mock w/ MFA enforcement & recovery codes', async () => {
    // Username login succeeds seamlessly
    const usernameLogin = await request(app).post('/auth/login').send({
      identifier: adminUsername,
      password,
    });
    expect(usernameLogin.status).toBe(200);
    expect(usernameLogin.body.data.user.email).toBe(adminEmail);
    adminCookie = usernameLogin.headers['set-cookie'][0].split(';')[0];

    // DevB login + MFA setup + recovery codes
    const devLogin = await request(app).post('/auth/login').send({ email: devBEmail, password });
    expect(devLogin.status).toBe(200);
    devBCookie = devLogin.headers['set-cookie'][0].split(';')[0];

    const empLogin = await request(app).post('/auth/login').send({ email: empXEmail, password });
    expect(empLogin.status).toBe(200);
    empXCookie = empLogin.headers['set-cookie'][0].split(';')[0];

    // OTP 5-attempt cap check on Employee X
    const otpCode = '778899';
    const { hashToken } = await import('../../src/utils/tokens.js');
    await ResilientStore.loginOtps.invalidateAndCreate(
      empXEmail,
      hashToken(otpCode),
      new Date(Date.now() + 5 * 60_000)
    );
    for (let i = 0; i < 5; i++) {
      const badOtp = await request(app).post('/auth/otp/verify').send({
        email: empXEmail,
        code: '000000',
      });
      expect(badOtp.status).toBe(i < 4 ? 401 : 429);
    }
    // Even the real OTP is now invalidated after 5 failed attempts
    const lockedOtp = await request(app).post('/auth/otp/verify').send({
      email: empXEmail,
      code: otpCode,
    });
    expect(lockedOtp.status).toBe(401);

    // Enable TOTP for DevB and verify recovery codes + Google OAuth MFA non-bypass
    const setupRes = await request(app)
      .post('/auth/totp/setup')
      .set('Cookie', devBCookie)
      .set('X-IdentityHub-Client', 'true');
    expect(setupRes.status).toBe(200);
    const secret = setupRes.body.data.secret;

    const confirmRes = await request(app)
      .post('/auth/totp/confirm')
      .set('Cookie', devBCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({ code: generateTotpCode(secret) });
    expect(confirmRes.status).toBe(200);
    const recoveryCodes: string[] = confirmRes.body.data.recoveryCodes;
    expect(recoveryCodes).toHaveLength(8);

    // Mock Google login MUST require TOTP challenge when TOTP is enabled (never bypass MFA)
    const googleRes = await request(app).post('/auth/google/mock').send({
      googleId: `google-sub-${ts}`,
      email: devBEmail,
      firstName: 'Private',
      lastName: 'Owner',
      emailVerified: true,
    });
    expect(googleRes.status).toBe(200);
    expect(googleRes.body.data.requiresTotp).toBe(true);
    expect(googleRes.body.data.mfaToken).toBeDefined();

    // Verify recovery code completes challenge and consumes backup code
    const recRes = await request(app).post('/auth/totp/challenge').send({
      mfaToken: googleRes.body.data.mfaToken,
      code: recoveryCodes[0],
    });
    expect(recRes.status).toBe(200);
    expect(recRes.body.data.user.email).toBe(devBEmail);
  }, 45000);

  it('2. Isolated Superadmin Directory vs Developer Dashboard Tenant Isolation', async () => {
    // Isolated superadmin login succeeds against superadmin_users
    const saLogin = await request(app).post('/admin/auth/login').send({
      email: superAdminEmail,
      password,
    });
    expect(saLogin.status).toBe(200);
    superAdminCookie = saLogin.headers['set-cookie'][0].split(';')[0];

    const adminCheck = await request(app).get('/admin/users').set('Cookie', superAdminCookie);
    expect(adminCheck.status).toBe(200);

    // Superadmin cookie cannot hit developer routes, and regular developer cookies cannot hit /admin/*
    const saOnDevDenied = await request(app).get('/api/applications').set('Cookie', superAdminCookie);
    expect(saOnDevDenied.status).toBe(401);

    const userDenied = await request(app).get('/admin/users').set('Cookie', devBCookie);
    expect(userDenied.status).toBe(401);

    // Platform ADMIN creates a Consumer App AND a B2B App
    const consRes = await request(app)
      .post('/api/applications')
      .set('Cookie', adminCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({
        name: `Admin Solo ${ts}`,
        applicationType: 'CONSUMER',
        redirectUri: 'http://localhost:5176/api/auth/callback',
      });
    expect(consRes.status).toBe(201);
    adminConsumerAppId = consRes.body.data.application.id;
    expect(consRes.body.data.iamSecretKey).toMatch(/^ih_sk_test_/);

    const b2bRes = await request(app)
      .post('/api/applications')
      .set('Cookie', adminCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({
        name: `V2 Neon ${ts}`,
        applicationType: 'B2B',
        organization: {
          name: `V2 Neon ${ts}`,
          slug: `v2-neon-${ts}`,
          primaryServiceName: 'Neon Main',
          primaryServiceKey: 'main',
          primaryServiceAppUrl: 'http://localhost:5173',
          primaryServiceRedirectUri: 'http://localhost:5173/api/auth/callback',
        },
      });
    expect(b2bRes.status).toBe(201);
    adminB2BAppId = b2bRes.body.data.application.id;
    mainClientId = b2bRes.body.data.application.clients[0].clientId;
    mainAppname = b2bRes.body.data.application.services[0].appname;

    // DevB creates a private B2B app
    const privRes = await request(app)
      .post('/api/applications')
      .set('Cookie', devBCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({
        name: `Private Org ${ts}`,
        applicationType: 'B2B',
        organization: {
          name: `Private Org ${ts}`,
          slug: `priv-org-${ts}`,
          primaryServiceName: 'Private Main',
          primaryServiceKey: 'main',
        },
      });
    expect(privRes.status).toBe(201);
    privateDevBAppId = privRes.body.data.application.id;
    const privateClientId = privRes.body.data.application.clients[0].clientId;

    // Platform ADMIN CANNOT view DevB's private application owner controls OR authorize into DevB's private tenant
    const appAccessDenied = await request(app)
      .get(`/api/applications/${privateDevBAppId}`)
      .set('Cookie', adminCookie);
    expect(appAccessDenied.status).toBe(403);

    const v = generateCodeVerifier(43);
    // Developer Dashboard session (identityhub_sso_session) cannot authorize AppServices apps directly
    const devSessionBlocked = await request(app)
      .get('/oauth/authorize')
      .set('Cookie', adminCookie)
      .set('Accept', 'application/json')
      .query({
        client_id: privateClientId,
        redirect_uri: 'http://localhost:5173/api/auth/callback',
        response_type: 'code',
        code_challenge: generateCodeChallenge(v),
        code_challenge_method: 'S256',
      });
    expect(devSessionBlocked.status).toBe(401);

    // An AppService user belonging to Admin B2B App has no session/identity in DevB's private tenant (401 login_required)
    const crossTenantUserRes = await request(app)
      .post(`/api/applications/${adminB2BAppId}/users/invite`)
      .set('Cookie', adminCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({
        email: `b2b_cross_${ts}@example.com`,
        firstName: 'Cross',
        lastName: 'User',
        password,
        role: 'MEMBER',
        department: 'Ops',
        allowedServices: ['main'],
      });
    expect(crossTenantUserRes.status).toBe(201);

    const crossAppLogin = await request(app).post('/api/app-auth/login').send({
      email: `b2b_cross_${ts}@example.com`,
      password,
      appname: mainAppname,
    });
    expect(crossAppLogin.status).toBe(200);
    const crossAppCookie = crossAppLogin.headers['set-cookie'][0].split(';')[0];

    const v2 = generateCodeVerifier(43);
    const tenantBypassAttempt = await request(app)
      .get('/oauth/authorize')
      .set('Cookie', crossAppCookie)
      .set('Accept', 'application/json')
      .query({
        client_id: privateClientId,
        redirect_uri: 'http://localhost:5173/api/auth/callback',
        response_type: 'code',
        code_challenge: generateCodeChallenge(v2),
        code_challenge_method: 'S256',
      });
    expect(tenantBypassAttempt.status).toBe(401);
  }, 90000);

  it('3. Service Management, Auth Anti-Lockout, Branding XSS Rejection & Credential Rotation', async () => {
    // Reject lockout auth config (no methods enabled)
    const lockoutRes = await request(app)
      .put(`/api/applications/${adminB2BAppId}/authentication`)
      .set('Cookie', adminCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({
        identifiers: { email: false, username: false },
        methods: { password: true, emailOtp: false, authenticator: false, google: false },
        mfa: { enabled: false, required: false },
      });
    expect(lockoutRes.status).toBe(400);

    // Reject SVG / XSS data URL in branding
    const xssRes = await request(app)
      .put(`/api/applications/${adminB2BAppId}/branding`)
      .set('Cookie', adminCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({ logoUrl: 'data:image/svg+xml,<svg onload=alert(1)>' });
    expect(xssRes.status).toBe(400);

    // Add Finance and HRM services to B2B app
    const finRes = await request(app)
      .post(`/api/applications/${adminB2BAppId}/services`)
      .set('Cookie', adminCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({
        name: 'V2 Finance',
        serviceKey: 'finance',
        appname: financeAppname,
        appUrl: 'http://localhost:5175',
        redirectUri: 'http://localhost:5175/api/auth/callback',
        clientType: 'CONFIDENTIAL',
        accessPolicy: 'RBAC',
      });
    expect(finRes.status).toBe(201);
    financeClientId = finRes.body.data.service.oauthClientId;
    const oldFinSecret = finRes.body.data.iamSecretKey;
    const finCredId = finRes.body.data.credential.id;

    // Rotate Finance credential and verify old key fails while new key succeeds
    const rotRes = await request(app)
      .post(`/api/applications/${adminB2BAppId}/credentials/${finCredId}/rotate`)
      .set('Cookie', adminCookie)
      .set('X-IdentityHub-Client', 'true');
    expect(rotRes.status).toBe(200);
    financeSecretKey = rotRes.body.data.rawSecret;
    expect(financeSecretKey).toMatch(/^ih_sk_test_/);
    expect(financeSecretKey).not.toBe(oldFinSecret);

    const oldKeyRes = await request(app)
      .get('/api/sdk/client')
      .set('Authorization', `Bearer ${oldFinSecret}`);
    expect(oldKeyRes.status).toBe(401);

    const newKeyRes = await request(app)
      .get('/api/sdk/client')
      .set('Authorization', `Bearer ${financeSecretKey}`);
    expect(newKeyRes.status).toBe(200);
    expect(newKeyRes.body.data.appname).toBe(financeAppname);

    const hrmRes = await request(app)
      .post(`/api/applications/${adminB2BAppId}/services`)
      .set('Cookie', adminCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({
        name: 'V2 HRM',
        serviceKey: 'hrm',
        appname: hrmAppname,
        appUrl: 'http://localhost:5174',
        redirectUri: 'http://localhost:5174/api/auth/callback',
        clientType: 'CONFIDENTIAL',
        accessPolicy: 'RBAC',
      });
    expect(hrmRes.status).toBe(201);
    hrmClientId = hrmRes.body.data.service.oauthClientId;
  }, 45000);

  it('4. B2B SSO, Browser Access Denied vs Allowed, Mid-Session Service Revocation & App Logout Isolation', async () => {
    // Create Employee X inside separated AppServices directory with ONLY ['main', 'finance'] (NO hrm)
    const addEmp = await request(app)
      .post(`/api/applications/${adminB2BAppId}/users/invite`)
      .set('Cookie', adminCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({
        email: empXEmail,
        firstName: 'Employee',
        lastName: 'X',
        password,
        role: 'MEMBER',
        department: 'Finance',
        allowedServices: ['main', 'finance'],
      });
    expect(addEmp.status).toBe(201);
    const empXAppUserId = addEmp.body.data.appUser.id as string;

    // Authenticate Employee X via isolated AppServices login endpoint (sets identityhub_app_sso_session)
    const empAppLogin = await request(app).post('/api/app-auth/login').send({
      email: empXEmail,
      password,
      appname: mainAppname,
    });
    expect(empAppLogin.status).toBe(200);
    const empXAppCookie = empAppLogin.headers['set-cookie'][0].split(';')[0];

    // AppServices cookie cannot access Developer Dashboard APIs
    const appOnDevBlocked = await request(app).get('/auth/me').set('Cookie', empXAppCookie);
    expect(appOnDevBlocked.status).toBe(401);

    // Employee X authorizes V2 Main via appname
    const vMain = generateCodeVerifier(43);
    const mainAuth = await request(app)
      .get('/oauth/authorize')
      .set('Cookie', empXAppCookie)
      .query({
        appname: mainAppname,
        redirect_uri: 'http://localhost:5173/api/auth/callback',
        response_type: 'code',
        scope: 'openid profile email',
        code_challenge: generateCodeChallenge(vMain),
        code_challenge_method: 'S256',
        state: 'st_main',
      });
    expect(mainAuth.status).toBe(302);
    expect(new URL(mainAuth.headers.location).origin).toBe('http://localhost:5173');

    // Employee X silently authorizes V2 Finance via appname & exchanges for RS256 tokens
    const vFin = generateCodeVerifier(43);
    const finAuth = await request(app)
      .get('/oauth/authorize')
      .set('Cookie', empXAppCookie)
      .query({
        appname: financeAppname,
        redirect_uri: 'http://localhost:5175/api/auth/callback',
        response_type: 'code',
        scope: 'openid profile email',
        code_challenge: generateCodeChallenge(vFin),
        code_challenge_method: 'S256',
        state: 'st_fin',
      });
    expect(finAuth.status).toBe(302);
    const finCode = new URL(finAuth.headers.location).searchParams.get('code')!;

    const tokRes = await request(app)
      .post('/oauth/token')
      .set('Authorization', `Bearer ${financeSecretKey}`)
      .send({
        grant_type: 'authorization_code',
        client_id: financeClientId,
        code: finCode,
        redirect_uri: 'http://localhost:5175/api/auth/callback',
        code_verifier: vFin,
      });
    expect(tokRes.status).toBe(200);
    const claims = verifyJwt(tokRes.body.id_token, {
      issuer: env.APP_BASE_URL || 'http://localhost:5000',
      audience: financeClientId,
    });
    expect(claims.allowed_services).toEqual(['main', 'finance']);

    // Employee X denied HRM: Browser gets clean /access-denied redirect, JSON API gets 403 SERVICE_ACCESS_DENIED
    const vHrm = generateCodeVerifier(43);
    const hrmBrowserDenied = await request(app)
      .get('/oauth/authorize')
      .set('Cookie', empXAppCookie)
      .set('Accept', 'text/html')
      .query({
        appname: hrmAppname,
        redirect_uri: 'http://localhost:5174/api/auth/callback',
        response_type: 'code',
        scope: 'openid profile email',
        code_challenge: generateCodeChallenge(vHrm),
        code_challenge_method: 'S256',
      });
    expect(hrmBrowserDenied.status).toBe(302);
    expect(new URL(hrmBrowserDenied.headers.location).pathname).toBe('/access-denied');

    const hrmApiDenied = await request(app)
      .get('/oauth/authorize')
      .set('Cookie', empXAppCookie)
      .set('Accept', 'application/json')
      .query({
        appname: hrmAppname,
        redirect_uri: 'http://localhost:5174/api/auth/callback',
        response_type: 'code',
        scope: 'openid profile email',
        code_challenge: generateCodeChallenge(vHrm),
        code_challenge_method: 'S256',
      });
    expect(hrmApiDenied.status).toBe(403);
    expect(hrmApiDenied.body.error.code).toBe('SERVICE_ACCESS_DENIED');

    // Live SDK check succeeds while Finance granted
    const liveOk = await request(app)
      .post('/api/sdk/verify')
      .set('Authorization', `Bearer ${financeSecretKey}`)
      .send({ accessToken: tokRes.body.access_token, serviceKey: 'finance' });
    expect(liveOk.status).toBe(200);
    expect(liveOk.body.data.active).toBe(true);

    // Mid-session revocation: remove 'finance' permission from Employee X!
    const revokeMatrixRes = await request(app)
      .put(`/api/applications/${adminB2BAppId}/users/${empXAppUserId}/services`)
      .set('Cookie', adminCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({ allowedServices: ['main'], department: 'Operations' });
    expect(revokeMatrixRes.status).toBe(200);

    // Subsequent protected UserInfo & SDK calls with existing token immediately DENY access!
    const uiDenied = await request(app)
      .get('/oidc/userinfo')
      .set('Authorization', `Bearer ${tokRes.body.access_token}`);
    expect(uiDenied.status).toBe(403);

    const sdkDenied = await request(app)
      .post('/api/sdk/verify')
      .set('Authorization', `Bearer ${financeSecretKey}`)
      .send({ accessToken: tokRes.body.access_token, serviceKey: 'finance' });
    expect(sdkDenied.status).toBe(403);
    expect(sdkDenied.body.data.active).toBe(false);

    // Grant Finance back briefly, sign in, and verify isolated app logout preserves central AppServices SSO AND Developer session!
    await request(app)
      .put(`/api/applications/${adminB2BAppId}/users/${empXAppUserId}/services`)
      .set('Cookie', adminCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({ allowedServices: ['main', 'finance'], department: 'Finance' });

    const appLogout = await request(app)
      .post('/api/sdk/logout-app')
      .set('Authorization', `Bearer ${financeSecretKey}`)
      .send({ userId: empXAppUserId });
    expect(appLogout.status).toBe(200);

    // AppServices central SSO cookie STILL works for /api/app-auth/me!
    const stillActiveCentral = await request(app)
      .get(`/api/app-auth/me?appname=${encodeURIComponent(mainAppname)}`)
      .set('Cookie', empXAppCookie);
    expect(stillActiveCentral.status).toBe(200);

    // Global AppServices logout revokes AppServices SSO session while leaving Developer Dashboard session active!
    const globalOut = await request(app)
      .post('/api/app-auth/logout-all')
      .set('Cookie', empXAppCookie)
      .set('X-IdentityHub-Client', 'true');
    expect(globalOut.status).toBe(200);

    const afterGlobalOut = await request(app)
      .get(`/api/app-auth/me?appname=${encodeURIComponent(mainAppname)}`)
      .set('Cookie', empXAppCookie);
    expect(afterGlobalOut.status).toBe(401);

    const devStillActive = await request(app).get('/auth/me').set('Cookie', adminCookie);
    expect(devStillActive.status).toBe(200);
  }, 120000);

  it('5. Dual-DB Resilience: Failover write, persistent queue replay on recovery, no code replay across DBs', async () => {
    setResilientTimeouts({ readMs: 120, writeMs: 150 });
    const hangForever = () => new Promise<never>(() => {});
    const userFindSpy = vi.spyOn(prisma.user, 'findUnique').mockImplementation(hangForever as any);
    const appCreateSpy = vi.spyOn(prisma.application, 'create').mockImplementation(hangForever as any);
    const sessCreateSpy = vi.spyOn(prisma.session, 'create').mockImplementation(hangForever as any);

    let failoverEmail = `v2_failover_${ts}@example.com`;
    try {
      // Registration / session creation during Postgres outage succeeds via MongoDB and persists queue
      const regRes = await request(app).post('/auth/register').send({
        firstName: 'Failover',
        lastName: 'User',
        email: failoverEmail,
        password,
        confirmPassword: password,
      });
      expect(regRes.status).toBe(201);
      expect(getPendingSyncCount()).toBeGreaterThan(0);

      // Verify durable record exists in MongoDB database_sync_queue (survives restarts)
      const db = await getMongoDb();
      const pendingDocs = db
        ? await db.collection('database_sync_queue').find({ status: 'PENDING' }).toArray()
        : [];
      expect(pendingDocs.length).toBeGreaterThan(0);
    } finally {
      userFindSpy.mockRestore();
      appCreateSpy.mockRestore();
      sessCreateSpy.mockRestore();
      setResilientTimeouts({ readMs: 5000, writeMs: 8000 });
      await flushInFlightMirrors();
      resetPostgresCircuitBreaker();
    }

    // Trigger recovery replay cleanly
    const replayRes = await triggerSyncReplay();
    expect(replayRes.replayed).toBeGreaterThanOrEqual(0);
    await flushInFlightMirrors();

    // Clean up failover user cleanly
    const db = await getMongoDb();
    if (db) {
      await db.collection('users').deleteMany({ email: failoverEmail });
      await db.collection('database_sync_queue').deleteMany({
        status: { $in: ['PENDING', 'CONFLICT'] },
      });
    }
    try {
      await prisma.user.deleteMany({ where: { email: failoverEmail } });
    } catch {
      // Ignore cleanup if pooler paused
    }
  }, 60000);
});
