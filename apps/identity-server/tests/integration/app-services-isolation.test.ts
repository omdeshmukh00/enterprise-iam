import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../../src/app.js';
import { prisma } from '../../src/config/database.js';
import { getMongoDb } from '../../src/db/mongo.js';
import { ResilientStore } from '../../src/db/resilientStore.js';
import { AppAuthService } from '../../src/services/appAuth.service.js';
import { PasswordService } from '../../src/services/password.service.js';
import { hashToken } from '../../src/utils/tokens.js';
import { generateCodeChallenge, generateCodeVerifier } from '../../src/crypto/pkce.js';
import { verifyJwt } from '../../src/crypto/jwt.js';
import { env } from '../../src/config/env.js';

describe('Separated AppServices Users Directory & Portal Isolation Tests', () => {
  const ts = Date.now();
  const password = 'AppIsoPassword123!';
  const devEmail = `iso_dev_${ts}@example.com`;
  const saEmail = `iso_sa_${ts}@example.com`;
  const appUserEmail = `iso_portal_user_${ts}@example.com`;
  const consumerUserEmail = `iso_consumer_user_${ts}@example.com`;

  let p1Appname = '';
  const p2Appname = `ISO-P2-${ts}`;
  const admAppname = `ISO-ADM-${ts}`;

  let devId = '';
  let saId = '';
  let b2bAppId = '';
  let consumerAppId = '';

  let devCookie = '';
  let saCookie = '';

  let p1ClientId = '';
  let p1Secret = '';
  let p2ClientId = '';
  let p2Secret = '';
  let consumerClientId = '';
  let consumerSecret = '';
  let appUserId = '';

  const extractCookie = (res: request.Response, cookieName: string) =>
    res.headers['set-cookie']
      .find((c: string) => c.startsWith(`${cookieName}=`))!
      .split(';')[0];

  beforeAll(async () => {
    const pwHash = await PasswordService.hashPassword(password);
    const now = new Date();
    const [dev, sa] = await Promise.all([
      ResilientStore.users.create({
        email: devEmail,
        passwordHash: pwHash,
        firstName: 'Portal',
        lastName: 'Developer',
        role: 'USER',
        status: 'ACTIVE',
        emailVerified: true,
        emailVerifiedAt: now,
      }),
      ResilientStore.superAdmins.create({
        email: saEmail,
        passwordHash: pwHash,
        firstName: 'Portal',
        lastName: 'SuperAdmin',
        role: 'SUPERADMIN',
        status: 'ACTIVE',
      }),
    ]);
    devId = dev.id;
    saId = sa.id;

    const [devLogin, saLogin] = await Promise.all([
      request(app).post('/auth/login').send({ email: devEmail, password }),
      request(app).post('/admin/auth/login').send({ email: saEmail, password }),
    ]);
    devCookie = extractCookie(devLogin, 'identityhub_sso_session');
    saCookie = extractCookie(saLogin, 'identityhub_superadmin_session');

    // Developer creates a B2B application suite with P1 (:5173) + P2 (:5174) + Admin (:5175)
    const b2bRes = await request(app)
      .post('/api/applications')
      .set('Cookie', devCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({
        name: `Testing Suite ${ts}`,
        applicationType: 'B2B',
        organization: {
          name: `Testing Org ${ts}`,
          slug: `iso-org-${ts}`,
          primaryServiceName: 'Portal 1 Main',
          primaryServiceKey: 'main',
          primaryServiceAppUrl: 'http://localhost:5173',
          primaryServiceRedirectUri: 'http://localhost:5173/api/auth/callback',
        },
      });
    expect(b2bRes.status).toBe(201);
    b2bAppId = b2bRes.body.data.application.id;
    p1ClientId = b2bRes.body.data.application.clients[0].clientId;
    p1Secret = b2bRes.body.data.iamSecretKey;
    p1Appname = b2bRes.body.data.application.services[0].appname;

    const p2Res = await request(app)
      .post(`/api/applications/${b2bAppId}/services`)
      .set('Cookie', devCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({
        name: 'Portal 2 Connected',
        serviceKey: 'connected',
        appname: p2Appname,
        appUrl: 'http://localhost:5174',
        redirectUri: 'http://localhost:5174/api/auth/callback',
        clientType: 'CONFIDENTIAL',
        accessPolicy: 'RBAC',
      });
    expect(p2Res.status).toBe(201);
    p2ClientId = p2Res.body.data.service.oauthClientId;
    p2Secret = p2Res.body.data.iamSecretKey;

    await request(app)
      .post(`/api/applications/${b2bAppId}/services`)
      .set('Cookie', devCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({
        name: 'Restricted Admin Portal',
        serviceKey: 'restricted',
        appname: admAppname,
        appUrl: 'http://localhost:5175',
        redirectUri: 'http://localhost:5175/api/auth/callback',
        clientType: 'CONFIDENTIAL',
        accessPolicy: 'RBAC',
      })
      .expect(201);

    // Separate Consumer application
    const consRes = await request(app)
      .post('/api/applications')
      .set('Cookie', devCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({
        name: `Consumer Isolated ${ts}`,
        applicationType: 'CONSUMER',
        redirectUri: 'http://localhost:5176/callback',
      });
    expect(consRes.status).toBe(201);
    consumerAppId = consRes.body.data.application.id;
    consumerClientId = consRes.body.data.application.clients[0].clientId;
    consumerSecret = consRes.body.data.iamSecretKey;
  }, 60000);

  afterAll(async () => {
    const appIds = [b2bAppId, consumerAppId].filter(Boolean);
    const db = await getMongoDb();
    if (db) {
      await db.collection('app_service_sessions').deleteMany({ applicationId: { $in: appIds } });
      await db.collection('app_service_users').deleteMany({ applicationId: { $in: appIds } });
      await db.collection('applications').deleteMany({ id: { $in: appIds } });
      await db.collection('superadmin_users').deleteMany({ id: saId });
      await db.collection('users').deleteMany({ id: devId });
    }
    try {
      await prisma.application.deleteMany({ where: { id: { in: appIds } } });
      await prisma.superAdminUser.deleteMany({ where: { id: saId } });
      await prisma.user.deleteMany({ where: { id: devId } });
    } catch {
      // Ignore cleanup timeouts
    }
    await prisma.$disconnect();
  }, 30000);

  it('1. Registers and logs into AppServices directory with isolated cookie, completely separate from Developer sessions', async () => {
    // End user registers via /api/app-auth/register scoped to P1
    const regRes = await request(app).post('/api/app-auth/register').send({
      firstName: 'Portal',
      lastName: 'EndUser',
      email: appUserEmail,
      password,
      confirmPassword: password,
      appname: p1Appname,
    });
    expect(regRes.status).toBe(201);
    appUserId = regRes.body.data.user.id;

    // Developer login on /auth/login MUST NOT find this AppServices user
    const devLoginAttempt = await request(app).post('/auth/login').send({
      email: appUserEmail,
      password,
    });
    expect(devLoginAttempt.status).toBe(401);

    // Grant connected service ('connected') in Dashboard
    await request(app)
      .put(`/api/applications/${b2bAppId}/users/${appUserId}/services`)
      .set('Cookie', devCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({ role: 'MEMBER', department: 'Ops', allowedServices: ['main', 'connected'] })
      .expect(200);

    // End user logs in via /api/app-auth/login -> sets ONLY identityhub_app_sso_session
    const appLogin = await request(app).post('/api/app-auth/login').send({
      email: appUserEmail,
      password,
      appname: p1Appname,
    });
    expect(appLogin.status).toBe(200);
    const appCookie = extractCookie(appLogin, 'identityhub_app_sso_session');
    expect(appCookie).toContain('identityhub_app_sso_session=');

    // Firewall checks:
    // a) AppServices cookie cannot open Developer Dashboard /auth/me or /api/applications
    await request(app).get('/auth/me').set('Cookie', appCookie).expect(401);
    await request(app).get('/api/applications').set('Cookie', appCookie).expect(401);

    // b) Developer cookie CANNOT open /oauth/authorize for P1 even when logged into Dashboard
    const vDev = generateCodeVerifier(43);
    const devHtmlAttempt = await request(app)
      .get('/oauth/authorize')
      .set('Cookie', devCookie)
      .set('Accept', 'text/html')
      .query({
        appname: p1Appname,
        redirect_uri: 'http://localhost:5173/api/auth/callback',
        response_type: 'code',
        code_challenge: generateCodeChallenge(vDev),
        code_challenge_method: 'S256',
      });
    expect(devHtmlAttempt.status).toBe(302);
    expect(new URL(devHtmlAttempt.headers.location).pathname).toBe('/sso/login');

    // c) AppServices cookie silently authenticates P1 and peer P2 without password prompt
    const v1 = generateCodeVerifier(43);
    const auth1 = await request(app)
      .get('/oauth/authorize')
      .set('Cookie', appCookie)
      .query({
        appname: p1Appname,
        redirect_uri: 'http://localhost:5173/api/auth/callback',
        response_type: 'code',
        code_challenge: generateCodeChallenge(v1),
        code_challenge_method: 'S256',
      });
    expect(auth1.status).toBe(302);
    expect(new URL(auth1.headers.location).origin).toBe('http://localhost:5173');

    const v2 = generateCodeVerifier(43);
    const auth2 = await request(app)
      .get('/oauth/authorize')
      .set('Cookie', appCookie)
      .query({
        appname: p2Appname,
        redirect_uri: 'http://localhost:5174/api/auth/callback',
        response_type: 'code',
        code_challenge: generateCodeChallenge(v2),
        code_challenge_method: 'S256',
      });
    expect(auth2.status).toBe(302);
    const code2 = new URL(auth2.headers.location).searchParams.get('code')!;

    const tok2 = await request(app)
      .post('/oauth/token')
      .set('Authorization', `Bearer ${p2Secret}`)
      .send({
        grant_type: 'authorization_code',
        client_id: p2ClientId,
        code: code2,
        redirect_uri: 'http://localhost:5174/api/auth/callback',
        code_verifier: v2,
      });
    expect(tok2.status).toBe(200);
    const idClaims = verifyJwt(tok2.body.id_token, {
      issuer: env.APP_BASE_URL || 'http://localhost:5000',
      audience: p2ClientId,
    });
    expect(idClaims.sub).toBe(appUserId);
    expect(idClaims.allowed_services).toEqual(['main', 'connected']);

    // Unauthorized service in same org is denied
    const vAdm = generateCodeVerifier(43);
    const deniedAdm = await request(app)
      .get('/oauth/authorize')
      .set('Cookie', appCookie)
      .set('Accept', 'application/json')
      .query({
        appname: admAppname,
        redirect_uri: 'http://localhost:5175/api/auth/callback',
        response_type: 'code',
        code_challenge: generateCodeChallenge(vAdm),
        code_challenge_method: 'S256',
      });
    expect(deniedAdm.status).toBe(403);
    expect(deniedAdm.body.error.code).toBe('SERVICE_ACCESS_DENIED');

    // Cross-application isolation: B2B AppServices session is rejected as unauthenticated (401) for Consumer app
    const vCross = generateCodeVerifier(43);
    const crossApp = await request(app)
      .get('/oauth/authorize')
      .set('Cookie', appCookie)
      .set('Accept', 'application/json')
      .query({
        client_id: consumerClientId,
        redirect_uri: 'http://localhost:5176/callback',
        response_type: 'code',
        code_challenge: generateCodeChallenge(vCross),
        code_challenge_method: 'S256',
      });
    expect(crossApp.status).toBe(401);

    // Portal logout-all clears ONLY AppServices SSO session; Developer session stays active!
    await request(app)
      .post('/api/app-auth/logout-all')
      .set('Cookie', appCookie)
      .set('X-IdentityHub-Client', 'true')
      .expect(200);

    await request(app)
      .get(`/api/app-auth/me?appname=${encodeURIComponent(p1Appname)}`)
      .set('Cookie', appCookie)
      .expect(401);

    await request(app).get('/auth/me').set('Cookie', devCookie).expect(200);
  }, 60000);

  it('2. Supports Consumer AppServices OTP login, Consent Approval, UserInfo, and SuperAdmin /admin/app-users management', async () => {
    await request(app)
      .post('/api/app-auth/register')
      .send({
        firstName: 'Consumer',
        lastName: 'User',
        email: consumerUserEmail,
        password,
        confirmPassword: password,
        clientId: consumerClientId,
      })
      .expect(201);

    const otpCode = '654321';
    await ResilientStore.loginOtps.invalidateAndCreate(
      `app:${consumerAppId}:${consumerUserEmail}`,
      hashToken(otpCode),
      new Date(Date.now() + 5 * 60_000)
    );

    const otpVerify = await request(app).post('/api/app-auth/otp/verify').send({
      email: consumerUserEmail,
      code: otpCode,
      clientId: consumerClientId,
    });
    expect(otpVerify.status).toBe(200);
    const consumerCookie = extractCookie(otpVerify, 'identityhub_app_sso_session');
    const consumerUserId = otpVerify.body.data.user.id as string;

    // Consumer OAuth consent + token exchange + UserInfo
    const vCons = generateCodeVerifier(43);
    const chCons = generateCodeChallenge(vCons);
    const authRes = await request(app)
      .get('/oauth/authorize')
      .set('Cookie', consumerCookie)
      .query({
        client_id: consumerClientId,
        redirect_uri: 'http://localhost:5176/callback',
        response_type: 'code',
        scope: 'openid profile email',
        code_challenge: chCons,
        code_challenge_method: 'S256',
        state: 'cons_state',
      });
    expect(authRes.status).toBe(302);
    expect(new URL(authRes.headers.location).pathname).toBe('/sso/consent');

    const consentRes = await request(app)
      .post('/oauth/consent')
      .set('Cookie', consumerCookie)
      .set('Accept', 'application/json')
      .set('X-IdentityHub-Client', 'true')
      .send({
        action: 'allow',
        client_id: consumerClientId,
        redirect_uri: 'http://localhost:5176/callback',
        scope: 'openid profile email',
        state: 'cons_state',
        code_challenge: chCons,
        code_challenge_method: 'S256',
      });
    expect(consentRes.status).toBe(200);
    const consCode = new URL(consentRes.body.data.redirectTo).searchParams.get('code')!;

    const tokRes = await request(app)
      .post('/oauth/token')
      .set('Authorization', `Bearer ${consumerSecret}`)
      .send({
        grant_type: 'authorization_code',
        client_id: consumerClientId,
        code: consCode,
        redirect_uri: 'http://localhost:5176/callback',
        code_verifier: vCons,
      });
    expect(tokRes.status).toBe(200);

    const uiRes = await request(app)
      .get('/oidc/userinfo')
      .set('Authorization', `Bearer ${tokRes.body.access_token}`);
    expect(uiRes.status).toBe(200);
    expect(uiRes.body.sub).toBe(consumerUserId);
    expect(uiRes.body.email).toBe(consumerUserEmail);

    // SuperAdmin AppServices directory list, suspend (revokes sessions), restore, delete
    const listRes = await request(app)
      .get(`/admin/app-users?search=${encodeURIComponent(consumerUserEmail)}`)
      .set('Cookie', saCookie);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.appUsers.some((u: any) => u.id === consumerUserId)).toBe(true);

    await request(app)
      .patch(`/admin/app-users/${consumerUserId}/status`)
      .set('Cookie', saCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({ status: 'SUSPENDED' })
      .expect(200);

    await request(app)
      .get(`/api/app-auth/me?client_id=${encodeURIComponent(consumerClientId)}`)
      .set('Cookie', consumerCookie)
      .expect(401);

    await request(app)
      .patch(`/admin/app-users/${consumerUserId}/status`)
      .set('Cookie', saCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({ status: 'ACTIVE' })
      .expect(200);

    await request(app)
      .delete(`/admin/app-users/${consumerUserId}`)
      .set('Cookie', saCookie)
      .set('X-IdentityHub-Client', 'true')
      .expect(200);
  }, 60000);

  it('3. Allows using Developer email independently in Portal, persists Google avatar across future non-Google logins, and isolates /access-denied redirects', async () => {
    const portalPassword = 'PortalOnlyPass123!';
    const expectedAvatar = `https://lh3.googleusercontent.com/a/test-avatar-${ts}=s96-c`;

    // Register SAME email (`devEmail`) inside AppServices B2B Portal with a different password
    const sameEmailReg = await request(app).post('/api/app-auth/register').send({
      firstName: 'Portal',
      lastName: 'SameMail',
      email: devEmail,
      password: portalPassword,
      confirmPassword: portalPassword,
      appname: p1Appname,
    });
    expect(sameEmailReg.status).toBe(201);
    const sameMailUserId = sameEmailReg.body.data.user.id as string;

    // Cross-password check: Developer password fails on Portal, Portal password fails on Developer Dashboard
    await request(app)
      .post('/api/app-auth/login')
      .send({ email: devEmail, password, appname: p1Appname })
      .expect(401);
    await request(app)
      .post('/auth/login')
      .send({ email: devEmail, password: portalPassword })
      .expect(401);

    // Enable Google method on b2bAppId and sign in `devEmail` via Google with avatar picture
    await request(app)
      .put(`/api/applications/${b2bAppId}/authentication`)
      .set('Cookie', devCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({
        identifiers: { email: true, username: true },
        methods: { password: true, emailOtp: true, authenticator: false, google: true },
        mfa: { enabled: false, required: false },
      })
      .expect(200);

    const googleRes = await AppAuthService.authenticateWithGoogle({
      googleId: `google_portal_${ts}`,
      email: devEmail,
      firstName: 'Portal',
      lastName: 'SameMail',
      avatarUrl: expectedAvatar,
      emailVerified: true,
      appname: p1Appname,
      applicationId: b2bAppId,
    });
    expect('user' in googleRes && googleRes.user.avatarUrl).toBe(expectedAvatar);

    // HTML unauthorized Portal 2 access redirects to /access-denied?scope=app... (no Dashboard link leak)
    const googleAppCookie = `identityhub_app_sso_session=${(googleRes as { rawToken: string }).rawToken}`;
    const vAdm = generateCodeVerifier(43);
    const deniedHtml = await request(app)
      .get('/oauth/authorize')
      .set('Cookie', googleAppCookie)
      .set('Accept', 'text/html')
      .query({
        appname: admAppname,
        redirect_uri: 'http://localhost:5175/api/auth/callback',
        response_type: 'code',
        code_challenge: generateCodeChallenge(vAdm),
        code_challenge_method: 'S256',
      });
    expect(deniedHtml.status).toBe(302);
    const denyUrl = new URL(deniedHtml.headers.location);
    expect(denyUrl.pathname).toBe('/access-denied');
    expect(denyUrl.searchParams.get('scope')).toBe('app');
    expect(denyUrl.searchParams.get('appname')).toBe(admAppname);
    expect(denyUrl.searchParams.get('app_url')).toBe('http://localhost:5175');
    expect(denyUrl.searchParams.get('return_to')).toContain('/oauth/authorize');

    // Now sign the SAME user in later via Email OTP (non-Google!) -> persisted Google avatar STILL returns in /me, id_token picture, and /oidc/userinfo!
    const otpCode = '112233';
    await ResilientStore.loginOtps.invalidateAndCreate(
      `app:${b2bAppId}:${devEmail}`,
      hashToken(otpCode),
      new Date(Date.now() + 5 * 60_000)
    );
    const otpLogin = await request(app).post('/api/app-auth/otp/verify').send({
      email: devEmail,
      code: otpCode,
      appname: p1Appname,
    });
    expect(otpLogin.status).toBe(200);
    expect(otpLogin.body.data.user.avatarUrl).toBe(expectedAvatar);
    const otpAppCookie = extractCookie(otpLogin, 'identityhub_app_sso_session');

    // Grant both main & connected services to this user
    await request(app)
      .put(`/api/applications/${b2bAppId}/users/${sameMailUserId}/services`)
      .set('Cookie', devCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({ role: 'MEMBER', department: 'Ops', allowedServices: ['main', 'connected'] })
      .expect(200);

    // Exchange authorization codes for BOTH Portal 1 and Portal 2
    const v1 = generateCodeVerifier(43);
    const a1 = await request(app)
      .get('/oauth/authorize')
      .set('Cookie', otpAppCookie)
      .query({
        appname: p1Appname,
        redirect_uri: 'http://localhost:5173/api/auth/callback',
        response_type: 'code',
        scope: 'openid profile email',
        code_challenge: generateCodeChallenge(v1),
        code_challenge_method: 'S256',
      });
    expect(a1.status).toBe(302);
    const c1 = new URL(a1.headers.location).searchParams.get('code')!;
    const t1 = await request(app)
      .post('/oauth/token')
      .set('Authorization', `Bearer ${p1Secret}`)
      .send({
        grant_type: 'authorization_code',
        client_id: p1ClientId,
        code: c1,
        redirect_uri: 'http://localhost:5173/api/auth/callback',
        code_verifier: v1,
      });
    expect(t1.status).toBe(200);
    const claims1 = verifyJwt(t1.body.id_token, {
      issuer: env.APP_BASE_URL || 'http://localhost:5000',
      audience: p1ClientId,
    });
    expect(claims1.picture).toBe(expectedAvatar);

    const uiRes = await request(app)
      .get('/oidc/userinfo')
      .set('Authorization', `Bearer ${t1.body.access_token}`);
    expect(uiRes.status).toBe(200);
    expect(uiRes.body.picture).toBe(expectedAvatar);

    const v2 = generateCodeVerifier(43);
    const a2 = await request(app)
      .get('/oauth/authorize')
      .set('Cookie', otpAppCookie)
      .query({
        appname: p2Appname,
        redirect_uri: 'http://localhost:5174/api/auth/callback',
        response_type: 'code',
        scope: 'openid profile email',
        code_challenge: generateCodeChallenge(v2),
        code_challenge_method: 'S256',
      });
    expect(a2.status).toBe(302);
    const c2 = new URL(a2.headers.location).searchParams.get('code')!;
    const t2 = await request(app)
      .post('/oauth/token')
      .set('Authorization', `Bearer ${p2Secret}`)
      .send({
        grant_type: 'authorization_code',
        client_id: p2ClientId,
        code: c2,
        redirect_uri: 'http://localhost:5174/api/auth/callback',
        code_verifier: v2,
      });
    expect(t2.status).toBe(200);

    // Both portals active before revocation
    await request(app)
      .post('/api/sdk/verify')
      .set('Authorization', `Bearer ${p1Secret}`)
      .send({ accessToken: t1.body.access_token, userId: sameMailUserId })
      .expect(200);
    await request(app)
      .post('/api/sdk/verify')
      .set('Authorization', `Bearer ${p2Secret}`)
      .send({ accessToken: t2.body.access_token, userId: sameMailUserId })
      .expect(200);

    // Revoke session via /api/sdk/revoke-all -> BOTH portals + central AppServices SSO revoked, Developer Dashboard stays signed in!
    const revokeAllRes = await request(app)
      .post('/api/sdk/revoke-all')
      .set('Authorization', `Bearer ${p1Secret}`)
      .send({ userId: sameMailUserId });
    expect(revokeAllRes.status).toBe(200);

    const p1After = await request(app)
      .post('/api/sdk/verify')
      .set('Authorization', `Bearer ${p1Secret}`)
      .send({ accessToken: t1.body.access_token, userId: sameMailUserId });
    expect(p1After.status).toBe(401);
    expect(p1After.body.data.active).toBe(false);

    const p2After = await request(app)
      .post('/api/sdk/verify')
      .set('Authorization', `Bearer ${p2Secret}`)
      .send({ accessToken: t2.body.access_token, userId: sameMailUserId });
    expect(p2After.status).toBe(401);
    expect(p2After.body.data.active).toBe(false);

    await request(app)
      .get(`/api/app-auth/me?appname=${encodeURIComponent(p1Appname)}`)
      .set('Cookie', otpAppCookie)
      .expect(401);

    // Developer session with same `devEmail` on :3002 remains 200 active!
    await request(app).get('/auth/me').set('Cookie', devCookie).expect(200);
  }, 60000);
});
