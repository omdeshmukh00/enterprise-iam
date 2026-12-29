import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import app from '../../src/app.js';
import { prisma } from '../../src/config/database.js';
import { ResilientStore } from '../../src/db/resilientStore.js';
import { generateTotpCode } from '../../src/crypto/totp.js';

describe('TOTP Signup, Login & Security Management Integration Tests', () => {
  const testEmail = `totptest_${Date.now()}@example.com`;
  const testPassword = 'StrongPassword123!';
  let totpSecret = '';
  let signupSetupToken = '';
  let consumedSignupCode = '';
  let sessionCookie = '';

  afterAll(async () => {
    try {
      await prisma.user.deleteMany({
        where: { email: { contains: 'totptest_' } },
      });
    } catch {
      // Ignore transient cleanup failure
    }
    await prisma.$disconnect();
  }, 30000);

  it('should register a user with setupTotp=true and return QR code + setupToken', async () => {
    const res = await request(app).post('/auth/register').send({
      firstName: 'Totp',
      lastName: 'Tester',
      email: testEmail,
      password: testPassword,
      confirmPassword: testPassword,
      setupTotp: true,
    });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.totpEnabled).toBe(false);
    expect(res.body.data.totpSetup).toBeDefined();
    expect(res.body.data.totpSetup.secret).toMatch(/^[A-Z2-7]+$/);
    expect(res.body.data.totpSetup.qrCodeDataUrl).toContain('data:image/png;base64,');
    expect(res.body.data.totpSetup.setupToken).toBeDefined();

    totpSecret = res.body.data.totpSetup.secret;
    signupSetupToken = res.body.data.totpSetup.setupToken;
  }, 30000);

  it('should reject invalid TOTP code during signup confirmation', async () => {
    const res = await request(app).post('/auth/totp/confirm-signup').send({
      setupToken: signupSetupToken,
      code: '000000',
    });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INVALID_TOTP');
  }, 30000);

  it('should confirm signup TOTP enrollment with valid current 6-digit code', async () => {
    consumedSignupCode = generateTotpCode(totpSecret);
    const res = await request(app).post('/auth/totp/confirm-signup').send({
      setupToken: signupSetupToken,
      code: consumedSignupCode,
    });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.totpEnabled).toBe(true);
  }, 30000);

  it('should reject immediate replay of the same TOTP code on login', async () => {
    const res = await request(app).post('/auth/totp/verify').send({
      email: testEmail,
      code: consumedSignupCode,
    });

    // Step was consumed during confirm-signup
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_TOTP');
  }, 30000);

  it('should require TOTP challenge when logging in with password if TOTP is enabled', async () => {
    const loginRes = await request(app).post('/auth/login').send({
      email: testEmail,
      password: testPassword,
    });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.success).toBe(true);
    expect(loginRes.body.data.requiresTotp).toBe(true);
    expect(loginRes.body.data.mfaToken).toBeDefined();
    expect(loginRes.headers['set-cookie']).toBeUndefined();

    // Advance one TOTP step logically by resetting totpLastUsedStep for deterministic test execution
    const foundUser = await ResilientStore.users.findByEmail(testEmail);
    if (foundUser) {
      await ResilientStore.users.update(foundUser.id, { totpLastUsedStep: null });
    }

    const validCode = generateTotpCode(totpSecret);
    const challengeRes = await request(app).post('/auth/totp/challenge').send({
      mfaToken: loginRes.body.data.mfaToken,
      code: validCode,
    });

    expect(challengeRes.status).toBe(200);
    expect(challengeRes.body.success).toBe(true);
    expect(challengeRes.body.data.user.email).toBe(testEmail);
    const cookies = challengeRes.headers['set-cookie'];
    expect(cookies).toBeDefined();
    sessionCookie = cookies[0].split(';')[0];
  }, 30000);

  it('should authenticate directly via /auth/totp/verify when next step is available', async () => {
    const foundUser = await ResilientStore.users.findByEmail(testEmail);
    if (foundUser) {
      await ResilientStore.users.update(foundUser.id, { totpLastUsedStep: null });
    }

    const validCode = generateTotpCode(totpSecret);
    const res = await request(app).post('/auth/totp/verify').send({
      email: testEmail,
      code: validCode,
    });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.email).toBe(testEmail);
    expect(res.headers['set-cookie']).toBeDefined();
  }, 30000);

  it('should allow authenticated user to disable TOTP and login with password directly afterward', async () => {
    const disableRes = await request(app)
      .post('/auth/totp/disable')
      .set('Cookie', sessionCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({
        password: testPassword,
      });

    expect(disableRes.status).toBe(200);
    expect(disableRes.body.success).toBe(true);
    expect(disableRes.body.data.user.totpEnabled).toBe(false);

    const passwordLoginRes = await request(app).post('/auth/login').send({
      email: testEmail,
      password: testPassword,
    });

    expect(passwordLoginRes.status).toBe(200);
    expect(passwordLoginRes.body.data.requiresTotp).toBeUndefined();
    expect(passwordLoginRes.body.data.user.email).toBe(testEmail);
  }, 30000);
});
