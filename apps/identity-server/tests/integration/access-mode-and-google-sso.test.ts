import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import app from '../../src/app.js';
import { prisma } from '../../src/config/database.js';
import { getMongoDb } from '../../src/db/mongo.js';
import { ResilientStore, flushInFlightMirrors } from '../../src/db/resilientStore.js';
import { PasswordService } from '../../src/services/password.service.js';
import { env } from '../../src/config/env.js';

describe('Access Mode, Waitlist, Allowlist & Custom Google SSO Credentials Integration Tests', () => {
  const ts = Date.now();
  const ownerEmail = `sso_owner_${ts}@example.com`;
  const password = 'StrongPassword123!';
  let ownerCookie = '';
  let ownerId = '';

  let consumerAppId = '';
  let consumerClientId = '';

  let b2bAppId = '';
  let b2bClientId = '';

  const customGoogleClientId = `custom-client-${ts}.apps.googleusercontent.com`;
  const customGoogleClientSecret = `GOCSPX-customSecretValue${ts}99`;
  const createdUserEmails: string[] = [ownerEmail];

  beforeAll(async () => {
    const pwHash = await PasswordService.hashPassword(password);
    const owner = await ResilientStore.users.create({
      email: ownerEmail,
      passwordHash: pwHash,
      firstName: 'App',
      lastName: 'Owner',
      role: 'USER',
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
    });
    ownerId = owner.id;

    const loginRes = await request(app)
      .post('/auth/login')
      .send({ email: ownerEmail, password })
      .expect(200);
    ownerCookie = loginRes.headers['set-cookie'][0];

    const createConsumer = await request(app)
      .post('/api/applications')
      .set('Cookie', ownerCookie)
      .send({
        name: `GoogleCustomApp-${ts}`,
        applicationType: 'CONSUMER',
        redirectUri: 'http://localhost:4100/callback',
      })
      .expect(201);

    consumerAppId = createConsumer.body.data.application.id;
    consumerClientId = createConsumer.body.data.application.primaryClientId;

    const createB2B = await request(app)
      .post('/api/applications')
      .set('Cookie', ownerCookie)
      .send({
        name: `InviteB2BApp-${ts}`,
        applicationType: 'B2B',
        organization: {
          name: `InviteOrg-${ts}`,
          primaryServiceAppUrl: 'http://localhost:5199',
          primaryServiceRedirectUri: 'http://localhost:5199/callback',
        },
      })
      .expect(201);

    b2bAppId = createB2B.body.data.application.id;
    b2bClientId = createB2B.body.data.application.primaryClientId;
  });

  afterAll(async () => {
    try {
      for (const appId of [consumerAppId, b2bAppId].filter(Boolean)) {
        await prisma.application.deleteMany({ where: { id: appId } });
      }
      await prisma.user.deleteMany({ where: { email: { in: createdUserEmails } } });
      const db = await getMongoDb();
      if (db) {
        for (const appId of [consumerAppId, b2bAppId].filter(Boolean)) {
          await db.collection('applications').deleteMany({ id: appId });
          await db.collection('application_sso_connections').deleteMany({ applicationId: appId });
          await db.collection('application_waitlist_entries').deleteMany({ applicationId: appId });
        }
        await db.collection('users').deleteMany({ email: { in: createdUserEmails } });
      }
    } catch {
      // ignore cleanup failures
    }
  });

  it('syncs Continue with Google toggle with SSO connections and enforces encrypted custom Google credentials end-to-end', async () => {
    // 1. Enable Google via Authentication config endpoint
    await request(app)
      .put(`/api/applications/${consumerAppId}/authentication`)
      .set('Cookie', ownerCookie)
      .send({
        identifiers: { email: true, username: false },
        methods: { password: true, emailOtp: true, authenticator: false, google: true },
        mfa: { enabled: false, required: false },
      })
      .expect(200);

    const listSsoRes = await request(app)
      .get(`/api/applications/${consumerAppId}/sso-connections`)
      .set('Cookie', ownerCookie)
      .expect(200);

    const initialGoogle = listSsoRes.body.data.ssoConnections.find((c: any) => c.provider === 'google');
    expect(initialGoogle).toBeTruthy();
    expect(initialGoogle.enabled).toBe(true);
    expect(initialGoogle.useCustomCredentials).toBe(false);
    expect(listSsoRes.body.data.authorizedRedirectUri).toBe(env.GOOGLE_REDIRECT_URI);

    // 2. Save custom Google Cloud credentials, allowed domain, scopes, and account selector prompt
    const saveCustomRes = await request(app)
      .put(`/api/applications/${consumerAppId}/sso-connections/google`)
      .set('Cookie', ownerCookie)
      .send({
        enabled: true,
        useCustomCredentials: true,
        customAppName: 'Custom Console App Name',
        customClientId: customGoogleClientId,
        customClientSecret: customGoogleClientSecret,
        allowedDomains: ['acme.com'],
        scopes: [
          'openid',
          'https://www.googleapis.com/auth/userinfo.email',
          'https://www.googleapis.com/auth/userinfo.profile',
        ],
        alwaysSelectAccount: true,
      })
      .expect(200);

    const savedConn = saveCustomRes.body.data.connection;
    expect(savedConn.useCustomCredentials).toBe(true);
    expect(savedConn.customClientId).toBe(customGoogleClientId);
    expect(savedConn.hasCustomClientSecret).toBe(true);
    expect(savedConn.customClientSecretMask).toContain('99');
    expect(savedConn.customClientSecretEncrypted).toBeUndefined();
    expect(savedConn.customAppName).toBe('Custom Console App Name');
    expect(savedConn.allowedDomains).toEqual(['acme.com']);

    await flushInFlightMirrors();
    const db = await getMongoDb();
    const mongoConn = db
      ? await db
          .collection('application_sso_connections')
          .findOne({ applicationId: consumerAppId, provider: 'google' })
      : null;
    expect(mongoConn?.customClientId).toBe(customGoogleClientId);
    expect(mongoConn?.customClientSecretEncrypted).toBeTruthy();
    expect(mongoConn?.customClientSecretEncrypted).not.toBe(customGoogleClientSecret);

    // 3. Re-saving allowedDomains without re-supplying clientSecret preserves stored encrypted secret cleanly
    await request(app)
      .put(`/api/applications/${consumerAppId}/sso-connections/google`)
      .set('Cookie', ownerCookie)
      .send({
        enabled: true,
        useCustomCredentials: true,
        customAppName: 'Custom Console App Name',
        customClientId: customGoogleClientId,
        allowedDomains: ['acme.com', 'partner.acme.com'],
        alwaysSelectAccount: true,
      })
      .expect(200);

    // 4. Starting /auth/google uses custom client_id (so Google shows custom console app name) + scopes + prompt
    const startRes = await request(app)
      .get('/auth/google')
      .query({ client_id: consumerClientId, login_path: '/sso/login' })
      .expect(302);

    const redirectUrl = new URL(startRes.headers.location);
    expect(redirectUrl.origin).toBe('https://accounts.google.com');
    expect(redirectUrl.searchParams.get('client_id')).toBe(customGoogleClientId);
    expect(redirectUrl.searchParams.get('prompt')).toBe('select_account');
    expect(redirectUrl.searchParams.get('scope')).toContain('userinfo.email');

    const signedState = redirectUrl.searchParams.get('state') || '';

    // 5. Public branding exposes googleUseCustomCredentials without leaking secrets
    const pubRes = await request(app)
      .get('/api/public/branding')
      .query({ client_id: consumerClientId })
      .expect(200);
    expect(pubRes.body.data.branding.googleUseCustomCredentials).toBe(true);
    expect(pubRes.body.data.branding.authConfig.methods.google).toBe(true);

    // 6. Verify callback token exchange sends custom client_id & decrypted custom client_secret!
    const acmeEmail = `alice_${ts}@acme.com`;
    createdUserEmails.push(acmeEmail);

    const originalFetch = globalThis.fetch;
    let capturedTokenBody = '';
    const fakeIdPayload = Buffer.from(JSON.stringify({ aud: customGoogleClientId })).toString('base64url');
    const fakeIdToken = `hdr.${fakeIdPayload}.sig`;

    vi.stubGlobal('fetch', async (url: string | URL | Request, init?: RequestInit) => {
      const target = typeof url === 'string' ? url : url.toString();
      if (target === 'https://oauth2.googleapis.com/token') {
        capturedTokenBody = String(init?.body || '');
        return new Response(
          JSON.stringify({ access_token: 'mock-access-tok', id_token: fakeIdToken }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (target === 'https://openidconnect.googleapis.com/v1/userinfo') {
        return new Response(
          JSON.stringify({
            sub: `google-sub-${ts}`,
            email: acmeEmail,
            given_name: 'Alice',
            family_name: 'Acme',
            email_verified: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return originalFetch(url, init);
    });

    try {
      const cbRes = await request(app)
        .get('/auth/google/callback')
        .query({ code: 'auth-code-123', state: signedState })
        .expect(302);

      expect(capturedTokenBody).toContain(`client_id=${encodeURIComponent(customGoogleClientId)}`);
      expect(capturedTokenBody).toContain(
        `client_secret=${encodeURIComponent(customGoogleClientSecret)}`
      );
      expect(cbRes.headers['set-cookie']).toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
    }

    // 7. Disallowed domain rejected with 403 GOOGLE_DOMAIN_NOT_ALLOWED
    const outsiderEmail = `outsider_${ts}@gmail.com`;
    createdUserEmails.push(outsiderEmail);
    const badDomainRes = await request(app)
      .post('/auth/google/mock')
      .send({
        googleId: `bad-sub-${ts}`,
        email: outsiderEmail,
        firstName: 'Outsider',
        lastName: 'User',
        clientId: consumerClientId,
      })
      .expect(403);
    expect(badDomainRes.body.error.code).toBe('GOOGLE_DOMAIN_NOT_ALLOWED');
  });

  it('enforces WAITLIST, INVITE_ONLY, and ALLOWLIST policies server-side across signup and Google SSO', async () => {
    // Allowlist domain removal on Google so Access Mode tests rule cleanly
    await request(app)
      .put(`/api/applications/${consumerAppId}/sso-connections/google`)
      .set('Cookie', ownerCookie)
      .send({
        enabled: true,
        useCustomCredentials: false,
        allowedDomains: [],
      })
      .expect(200);

    // 1. Switch Consumer app to WAITLIST mode
    await request(app)
      .put(`/api/applications/${consumerAppId}/access-mode`)
      .set('Cookie', ownerCookie)
      .send({
        accessMode: 'WAITLIST',
        allowlistEnabled: false,
        allowlistIdentifiers: [],
      })
      .expect(200);

    const waitlistEmail = `waitlist_${ts}@example.com`;
    createdUserEmails.push(waitlistEmail);

    // Register blocked while waitlisted
    const blockedReg = await request(app)
      .post('/auth/register')
      .send({
        firstName: 'Wait',
        lastName: 'User',
        email: waitlistEmail,
        password,
        confirmPassword: password,
        clientId: consumerClientId,
      })
      .expect(403);
    expect(blockedReg.body.error.code).toBe('WAITLIST_REQUIRED');

    // Google login also blocked while waitlisted
    const blockedGoogle = await request(app)
      .post('/auth/google/mock')
      .send({
        googleId: `wl-sub-${ts}`,
        email: waitlistEmail,
        firstName: 'Wait',
        lastName: 'User',
        clientId: consumerClientId,
      })
      .expect(403);
    expect(blockedGoogle.body.error.code).toBe('WAITLIST_REQUIRED');

    // User joins waitlist publicly
    const joinRes = await request(app)
      .post('/api/public/waitlist')
      .send({
        email: waitlistEmail,
        firstName: 'Wait',
        lastName: 'User',
        clientId: consumerClientId,
      })
      .expect(201);
    expect(joinRes.body.data.joined).toBe(true);
    expect(joinRes.body.data.status).toBe('PENDING');

    // Owner sees waitlist entry & approves it
    const modeRes = await request(app)
      .get(`/api/applications/${consumerAppId}/access-mode`)
      .set('Cookie', ownerCookie)
      .expect(200);
    expect(modeRes.body.data.accessPolicy.accessMode).toBe('WAITLIST');
    const entry = modeRes.body.data.waitlistEntries.find((e: any) => e.email === waitlistEmail);
    expect(entry).toBeTruthy();

    await request(app)
      .post(`/api/applications/${consumerAppId}/waitlist/${entry.id}/approve`)
      .set('Cookie', ownerCookie)
      .expect(200);

    // Approved user can now register!
    await request(app)
      .post('/auth/register')
      .send({
        firstName: 'Wait',
        lastName: 'User',
        email: waitlistEmail,
        password,
        confirmPassword: password,
        clientId: consumerClientId,
      })
      .expect(201);

    // 2. Test OPEN + Allowlist enforcement
    await request(app)
      .put(`/api/applications/${consumerAppId}/access-mode`)
      .set('Cookie', ownerCookie)
      .send({
        accessMode: 'OPEN',
        allowlistEnabled: true,
        allowlistIdentifiers: ['vip.company'],
      })
      .expect(200);

    const notAllowedEmail = `blocked_${ts}@random.org`;
    const allowedDomainEmail = `ok_${ts}@vip.company`;
    createdUserEmails.push(notAllowedEmail, allowedDomainEmail);

    const rejectRes = await request(app)
      .post('/auth/register')
      .send({
        firstName: 'Blocked',
        lastName: 'Person',
        email: notAllowedEmail,
        password,
        confirmPassword: password,
        clientId: consumerClientId,
      })
      .expect(403);
    expect(rejectRes.body.error.code).toBe('ALLOWLIST_RESTRICTED');

    await request(app)
      .post('/auth/register')
      .send({
        firstName: 'Vip',
        lastName: 'Person',
        email: allowedDomainEmail,
        password,
        confirmPassword: password,
        clientId: consumerClientId,
      })
      .expect(201);

    // 3. Test INVITE_ONLY enforcement on B2B app
    await request(app)
      .put(`/api/applications/${b2bAppId}/access-mode`)
      .set('Cookie', ownerCookie)
      .send({
        accessMode: 'INVITE_ONLY',
        allowlistEnabled: false,
        allowlistIdentifiers: [],
      })
      .expect(200);

    const uninvitedEmail = `uninvited_${ts}@example.com`;
    const invitedEmail = `invited_${ts}@example.com`;
    createdUserEmails.push(uninvitedEmail, invitedEmail);

    const uninvitedRes = await request(app)
      .post('/auth/register')
      .send({
        firstName: 'Uninvited',
        lastName: 'Person',
        email: uninvitedEmail,
        password,
        confirmPassword: password,
        clientId: b2bClientId,
      })
      .expect(403);
    expect(uninvitedRes.body.error.code).toBe('INVITE_ONLY');

    // Invite employee -> now permitted!
    await request(app)
      .post(`/api/applications/${b2bAppId}/users/invite`)
      .set('Cookie', ownerCookie)
      .send({
        email: invitedEmail,
        role: 'MEMBER',
        department: 'Engineering',
        allowedServices: ['main'],
      })
      .expect(201);

    await request(app)
      .post('/auth/register')
      .send({
        firstName: 'Invited',
        lastName: 'Member',
        email: invitedEmail,
        password,
        confirmPassword: password,
        clientId: b2bClientId,
      })
      .expect(201);
  });
});
