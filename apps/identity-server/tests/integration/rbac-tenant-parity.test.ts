import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../../src/app.js';
import { prisma } from '../../src/config/database.js';
import { ResilientStore } from '../../src/db/resilientStore.js';
import { PasswordService } from '../../src/services/password.service.js';
import { ConsentService } from '../../src/services/consent.service.js';
import { ClientService } from '../../src/services/client.service.js';
import { generateTotpCode } from '../../src/crypto/totp.js';
import { hashToken } from '../../src/utils/tokens.js';
import { generateCodeVerifier, generateCodeChallenge } from '../../src/crypto/pkce.js';

describe('Connected Consents, RBAC, Tenant Guard & Auth Parity Tests', () => {
  const ts = Date.now();
  const userAEmail = `rbac_a_${ts}@example.com`;
  const userBEmail = `rbac_b_${ts}@example.com`;
  const userCEmail = `rbac_c_${ts}@example.com`;
  const password = 'StrongPassword123!';

  let userAId = '';
  let userBId = '';
  let userCId = '';
  let cookieA = '';
  let cookieB = '';
  let cookieC = '';
  let orgId = '';
  let tenantClientId = `tenant-app-${ts}`;
  let totpSecret = '';

  beforeAll(async () => {
    await ClientService.ensureDefaultDevelopmentClients();
    const passwordHash = await PasswordService.hashPassword(password);

    const [a, b, c] = await Promise.all([
      ResilientStore.users.create({
        email: userAEmail,
        passwordHash,
        firstName: 'Alice',
        lastName: 'Owner',
        role: 'USER',
        status: 'ACTIVE',
        emailVerified: true,
        emailVerifiedAt: new Date(),
      }),
      ResilientStore.users.create({
        email: userBEmail,
        passwordHash,
        firstName: 'Bob',
        lastName: 'Member',
        role: 'USER',
        status: 'ACTIVE',
        emailVerified: true,
        emailVerifiedAt: new Date(),
      }),
      ResilientStore.users.create({
        email: userCEmail,
        passwordHash,
        firstName: 'Charlie',
        lastName: 'Outsider',
        role: 'USER',
        status: 'ACTIVE',
        emailVerified: true,
        emailVerifiedAt: new Date(),
      }),
    ]);

    userAId = a.id;
    userBId = b.id;
    userCId = c.id;

    const extractCookie = (res: request.Response) =>
      res.headers['set-cookie'][0].split(';')[0];

    const [loginA, loginB, loginC] = await Promise.all([
      request(app).post('/auth/login').send({ email: userAEmail, password }),
      request(app).post('/auth/login').send({ email: userBEmail, password }),
      request(app).post('/auth/login').send({ email: userCEmail, password }),
    ]);

    cookieA = extractCookie(loginA);
    cookieB = extractCookie(loginB);
    cookieC = extractCookie(loginC);
  }, 30000);

  afterAll(async () => {
    try {
      await prisma.oAuthClient.deleteMany({ where: { clientId: tenantClientId } });
      if (orgId) {
        await prisma.organization.deleteMany({ where: { id: orgId } });
      }
      await prisma.user.deleteMany({
        where: { email: { contains: `rbac_` } },
      });
    } catch {
      // Ignore transient cleanup failure
    }
    await prisma.$disconnect();
  }, 30000);

  describe('1. Connected Applications (Real Consents)', () => {
    it('should return empty consents for a newly created account', async () => {
      const res = await request(app).get('/users/consents').set('Cookie', cookieA);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.consents).toEqual([]);
    }, 30000);

    it('should list and revoke a connected application when consent is granted and revoked', async () => {
      await ConsentService.grantConsent(userAId, 'identityhub-crm', ['openid', 'profile']);

      const listRes = await request(app).get('/users/consents').set('Cookie', cookieA);
      expect(listRes.status).toBe(200);
      expect(listRes.body.data.consents).toHaveLength(1);
      expect(listRes.body.data.consents[0].clientId).toBe('identityhub-crm');
      expect(listRes.body.data.consents[0].launchUrl).toBe('http://localhost:3001');

      const revokeRes = await request(app)
        .delete('/users/consents/identityhub-crm')
        .set('Cookie', cookieA)
        .set('X-IdentityHub-Client', 'true');
      expect(revokeRes.status).toBe(200);

      const afterRes = await request(app).get('/users/consents').set('Cookie', cookieA);
      expect(afterRes.body.data.consents).toEqual([]);
    }, 30000);
  });

  describe('2. RBAC & Tenant Guard Enforcement', () => {
    it('should create an organization with creator as OWNER and isolate it from non-members', async () => {
      const createRes = await request(app)
        .post('/organizations')
        .set('Cookie', cookieA)
        .set('X-IdentityHub-Client', 'true')
        .send({ name: `Tenant Alpha ${ts}` });

      expect(createRes.status).toBe(201);
      expect(createRes.body.data.organization.role).toBe('OWNER');
      orgId = createRes.body.data.organization.id;

      // Outsider User B does not see User A's organization
      const listB = await request(app).get('/organizations').set('Cookie', cookieB);
      expect(listB.status).toBe(200);
      expect(listB.body.data.organizations.some((o: any) => o.id === orgId)).toBe(false);

      // Tenant Guard blocks User B from accessing User A's organization
      const detailsB = await request(app).get(`/organizations/${orgId}`).set('Cookie', cookieB);
      expect(detailsB.status).toBe(403);
      expect(detailsB.body.error.code).toBe('TENANT_ACCESS_DENIED');
    }, 30000);

    it('should enforce tenant-scoped RBAC roles (VIEWER vs ADMIN)', async () => {
      // OWNER invites User B as VIEWER
      const addRes = await request(app)
        .post(`/organizations/${orgId}/members`)
        .set('Cookie', cookieA)
        .set('X-IdentityHub-Client', 'true')
        .send({ email: userBEmail, role: 'VIEWER' });
      expect(addRes.status).toBe(201);

      // VIEWER can read org details
      const readB = await request(app).get(`/organizations/${orgId}`).set('Cookie', cookieB);
      expect(readB.status).toBe(200);
      expect(readB.body.data.myRole).toBe('VIEWER');

      // VIEWER cannot invite User C
      const inviteAttempt = await request(app)
        .post(`/organizations/${orgId}/members`)
        .set('Cookie', cookieB)
        .set('X-IdentityHub-Client', 'true')
        .send({ email: userCEmail, role: 'MEMBER' });
      expect(inviteAttempt.status).toBe(403);
      expect(inviteAttempt.body.error.code).toBe('FORBIDDEN_INSUFFICIENT_PERMISSIONS');
    }, 30000);

    it('should enforce Tenant Guard on tenant-scoped OAuth clients and system RBAC on admin routes', async () => {
      await ClientService.registerClient({
        clientId: tenantClientId,
        name: 'Tenant Scoped App',
        clientType: 'PUBLIC',
        redirectUris: ['http://localhost:3999/callback'],
        allowedScopes: ['openid', 'profile'],
        organizationId: orgId,
      });

      const verifier = generateCodeVerifier(43);
      const challenge = generateCodeChallenge(verifier);

      // Outsider User C cannot authorize tenant-scoped client
      const denyRes = await request(app)
        .get('/oauth/authorize')
        .set('Cookie', cookieC)
        .query({
          client_id: tenantClientId,
          redirect_uri: 'http://localhost:3999/callback',
          response_type: 'code',
          scope: 'openid profile',
          code_challenge: challenge,
          code_challenge_method: 'S256',
        });
      expect(denyRes.status).toBe(403);
      expect(denyRes.body.error.code).toBe('TENANT_ACCESS_DENIED');

      // Regular SSO user cannot access isolated superadmin role endpoint
      const adminDenied = await request(app)
        .patch(`/admin/users/${userBId}/role`)
        .set('Cookie', cookieA)
        .set('X-IdentityHub-Client', 'true')
        .send({ role: 'ADMIN' });
      expect(adminDenied.status).toBe(401);
      expect(adminDenied.body.error.code).toBe('SUPERADMIN_SESSION_REQUIRED');
    }, 30000);
  });

  describe('3. Password, Email OTP & TOTP Same-Account Parity', () => {
    it('should enforce TOTP MFA consistently across both Password and Email OTP logins', async () => {
      // Enable TOTP for User A
      const setupRes = await request(app)
        .post('/auth/totp/setup')
        .set('Cookie', cookieA)
        .set('X-IdentityHub-Client', 'true');
      expect(setupRes.status).toBe(200);
      totpSecret = setupRes.body.data.secret;

      const confirmRes = await request(app)
        .post('/auth/totp/confirm')
        .set('Cookie', cookieA)
        .set('X-IdentityHub-Client', 'true')
        .send({ code: generateTotpCode(totpSecret) });
      expect(confirmRes.status).toBe(200);
      expect(confirmRes.body.data.user.totpEnabled).toBe(true);

      // 1) Password login requires TOTP challenge
      const pwRes = await request(app).post('/auth/login').send({
        email: userAEmail,
        password,
      });
      expect(pwRes.status).toBe(200);
      expect(pwRes.body.data.requiresTotp).toBe(true);
      expect(pwRes.body.data.mfaToken).toBeDefined();

      // 2) Email OTP login ALSO requires TOTP challenge (cannot bypass TOTP MFA)
      const otpCode = '654321';
      await ResilientStore.loginOtps.invalidateAndCreate(
        userAEmail,
        hashToken(otpCode),
        new Date(Date.now() + 5 * 60 * 1000)
      );

      const otpRes = await request(app).post('/auth/otp/verify').send({
        email: userAEmail,
        code: otpCode,
      });
      expect(otpRes.status).toBe(200);
      expect(otpRes.body.data.requiresTotp).toBe(true);
      expect(otpRes.body.data.mfaToken).toBeDefined();

      // Complete challenge via /auth/totp/challenge
      await ResilientStore.users.update(userAId, { totpLastUsedStep: null });
      const challengeRes = await request(app).post('/auth/totp/challenge').send({
        mfaToken: otpRes.body.data.mfaToken,
        code: generateTotpCode(totpSecret),
      });
      expect(challengeRes.status).toBe(200);
      expect(challengeRes.body.data.user.email).toBe(userAEmail);
      expect(challengeRes.body.data.user.totpEnabled).toBe(true);
    }, 30000);
  });
});
