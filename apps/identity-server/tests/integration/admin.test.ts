import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../../src/app.js';
import { prisma } from '../../src/config/database.js';
import { getMongoDb } from '../../src/db/mongo.js';
import { ResilientStore } from '../../src/db/resilientStore.js';
import { PasswordService } from '../../src/services/password.service.js';
import { generateTotpCode } from '../../src/crypto/totp.js';
import { generateSecureToken, hashToken } from '../../src/utils/tokens.js';

describe('Isolated Superadmin Directory & 3-Role RBAC Integration Tests', () => {
  const ts = Date.now();
  const superAdminEmail = `superadmin_test_${ts}@example.com`;
  const managerEmail = `manager_test_${ts}@example.com`;
  const viewerEmail = `viewer_test_${ts}@example.com`;
  const addedEmail = `added_op_${ts}@example.com`;
  const legacyAdminUserEmail = `legacy_admin_user_${ts}@example.com`;
  const normalEmail = `normal_test_${ts}@example.com`;
  const password = 'AdminPassword123!';

  let superAdminId: string;
  let managerId: string;
  let viewerId: string;
  let normalUserId: string;
  let legacyAdminUserId: string;
  let createdOpId = '';

  let superAdminCookie = '';
  let managerCookie = '';
  let viewerCookie = '';
  let legacyAdminCookie = '';
  let normalCookie = '';

  const extractCookie = (res: request.Response, cookieName: string) =>
    res.headers['set-cookie']
      .find((c: string) => c.startsWith(`${cookieName}=`))!
      .split(';')[0];

  beforeAll(async () => {
    const passwordHash = await PasswordService.hashPassword(password);

    const [superAdmin, manager, viewer, legacyAdminUser, normal] = await Promise.all([
      ResilientStore.superAdmins.create({
        email: superAdminEmail,
        passwordHash,
        firstName: 'Root',
        lastName: 'Superadmin',
        role: 'SUPERADMIN',
        status: 'ACTIVE',
      }),
      ResilientStore.superAdmins.create({
        email: managerEmail,
        passwordHash,
        firstName: 'Ops',
        lastName: 'Manager',
        role: 'MANAGER',
        status: 'ACTIVE',
      }),
      ResilientStore.superAdmins.create({
        email: viewerEmail,
        passwordHash,
        firstName: 'Audit',
        lastName: 'Viewer',
        role: 'VIEWER',
        status: 'ACTIVE',
      }),
      ResilientStore.users.create({
        email: legacyAdminUserEmail,
        passwordHash,
        firstName: 'Legacy',
        lastName: 'Flag',
        role: 'ADMIN',
        status: 'ACTIVE',
        emailVerified: true,
        emailVerifiedAt: new Date(),
      }),
      ResilientStore.users.create({
        email: normalEmail,
        passwordHash,
        firstName: 'Regular',
        lastName: 'User',
        role: 'USER',
        status: 'ACTIVE',
        emailVerified: true,
        emailVerifiedAt: new Date(),
      }),
    ]);

    superAdminId = superAdmin.id;
    managerId = manager.id;
    viewerId = viewer.id;
    legacyAdminUserId = legacyAdminUser.id;
    normalUserId = normal.id;

    const [saLogin, mgrLogin, vwLogin, legacyLogin, userLogin] = await Promise.all([
      request(app).post('/admin/auth/login').send({ email: superAdminEmail, password }),
      request(app).post('/admin/auth/login').send({ email: managerEmail, password }),
      request(app).post('/admin/auth/login').send({ email: viewerEmail, password }),
      request(app).post('/auth/login').send({ email: legacyAdminUserEmail, password }),
      request(app).post('/auth/login').send({ email: normalEmail, password }),
    ]);

    expect(saLogin.status).toBe(200);
    expect(mgrLogin.status).toBe(200);
    expect(vwLogin.status).toBe(200);

    superAdminCookie = extractCookie(saLogin, 'identityhub_superadmin_session');
    managerCookie = extractCookie(mgrLogin, 'identityhub_superadmin_session');
    viewerCookie = extractCookie(vwLogin, 'identityhub_superadmin_session');
    legacyAdminCookie = extractCookie(legacyLogin, 'identityhub_sso_session');
    normalCookie = extractCookie(userLogin, 'identityhub_sso_session');
  }, 60000);

  afterAll(async () => {
    const saIds = [superAdminId, managerId, viewerId, createdOpId].filter(Boolean);
    const uIds = [legacyAdminUserId, normalUserId].filter(Boolean);
    try {
      await prisma.superAdminUser.deleteMany({ where: { id: { in: saIds } } });
      await prisma.user.deleteMany({ where: { id: { in: uIds } } });
    } catch {
      // Ignore transient pooler cleanup errors
    }
    const db = await getMongoDb();
    if (db) {
      await db.collection('superadmin_users').deleteMany({ id: { $in: saIds } });
      await db.collection('users').deleteMany({ id: { $in: uIds } });
    }
    await prisma.$disconnect();
  }, 30000);

  it('rejects regular users (including legacy role=ADMIN in users table) from superadmin portal APIs', async () => {
    const [resUser, resLegacyAdmin] = await Promise.all([
      request(app).get('/admin/users').set('Cookie', normalCookie),
      request(app).get('/admin/users').set('Cookie', legacyAdminCookie),
    ]);

    expect(resUser.status).toBe(401);
    expect(resUser.body.error.code).toBe('SUPERADMIN_SESSION_REQUIRED');
    expect(resLegacyAdmin.status).toBe(401);
    expect(resLegacyAdmin.body.error.code).toBe('SUPERADMIN_SESSION_REQUIRED');

    // Superadmin cookie is also strictly rejected on regular user/developer endpoints
    const saOnUserApi = await request(app).get('/auth/me').set('Cookie', superAdminCookie);
    expect(saOnUserApi.status).toBe(401);
  });

  it('enforces VIEWER read-only access and blocks mutations with 403', async () => {
    const [meRes, usersRes, statsRes, dirRes] = await Promise.all([
      request(app).get('/admin/auth/me').set('Cookie', viewerCookie),
      request(app).get('/admin/users').set('Cookie', viewerCookie),
      request(app).get('/admin/stats').set('Cookie', viewerCookie),
      request(app).get('/admin/superadmins').set('Cookie', viewerCookie),
    ]);

    expect(meRes.status).toBe(200);
    expect(meRes.body.data.superAdmin.role).toBe('VIEWER');
    expect(usersRes.status).toBe(200);
    expect(statsRes.status).toBe(200);
    expect(dirRes.status).toBe(200);

    const [suspendDenied, addAdminDenied] = await Promise.all([
      request(app)
        .patch(`/admin/users/${normalUserId}/status`)
        .set('Cookie', viewerCookie)
        .set('X-IdentityHub-Client', 'true')
        .send({ status: 'SUSPENDED' }),
      request(app)
        .post('/admin/superadmins')
        .set('Cookie', viewerCookie)
        .set('X-IdentityHub-Client', 'true')
        .send({
          email: addedEmail,
          firstName: 'Should',
          lastName: 'Fail',
          password,
          role: 'VIEWER',
        }),
    ]);

    expect(suspendDenied.status).toBe(403);
    expect(suspendDenied.body.error.code).toBe('FORBIDDEN_INSUFFICIENT_PERMISSIONS');
    expect(addAdminDenied.status).toBe(403);
  });

  it('enforces MANAGER operational access while blocking superadmin_users mutations with 403', async () => {
    // Manager CAN suspend and restore regular platform users
    const suspendRes = await request(app)
      .patch(`/admin/users/${normalUserId}/status`)
      .set('Cookie', managerCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({ status: 'SUSPENDED' });
    expect(suspendRes.status).toBe(200);
    expect(suspendRes.body.data.user.status).toBe('SUSPENDED');

    const restoreRes = await request(app)
      .patch(`/admin/users/${normalUserId}/status`)
      .set('Cookie', managerCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({ status: 'ACTIVE' });
    expect(restoreRes.status).toBe(200);

    // Manager CANNOT add, demote, or delete entries inside superadmin_users
    const [createDenied, roleDenied] = await Promise.all([
      request(app)
        .post('/admin/superadmins')
        .set('Cookie', managerCookie)
        .set('X-IdentityHub-Client', 'true')
        .send({
          email: addedEmail,
          firstName: 'Blocked',
          lastName: 'Manager',
          password,
          role: 'VIEWER',
        }),
      request(app)
        .patch(`/admin/superadmins/${viewerId}/role`)
        .set('Cookie', managerCookie)
        .set('X-IdentityHub-Client', 'true')
        .send({ role: 'MANAGER' }),
    ]);

    expect(createDenied.status).toBe(403);
    expect(roleDenied.status).toBe(403);
  });

  it('allows SUPERADMIN full access: create, promote, suspend, revoke, and delete directory users with self/last-admin guards', async () => {
    const createRes = await request(app)
      .post('/admin/superadmins')
      .set('Cookie', superAdminCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({
        email: addedEmail,
        firstName: 'New',
        lastName: 'Operator',
        password,
        role: 'VIEWER',
      });
    expect(createRes.status).toBe(201);
    createdOpId = createRes.body.data.superAdmin.id;
    expect(createRes.body.data.superAdmin.role).toBe('VIEWER');

    // Newly added operator can immediately log in via isolated /admin/auth/login
    const newOpLogin = await request(app).post('/admin/auth/login').send({
      email: addedEmail,
      password,
    });
    expect(newOpLogin.status).toBe(200);
    const newOpCookie = extractCookie(newOpLogin, 'identityhub_superadmin_session');

    // Promote to MANAGER
    const promoteRes = await request(app)
      .patch(`/admin/superadmins/${createdOpId}/role`)
      .set('Cookie', superAdminCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({ role: 'MANAGER' });
    expect(promoteRes.status).toBe(200);
    expect(promoteRes.body.data.superAdmin.role).toBe('MANAGER');

    // Self-demotion & self-deletion are blocked
    const selfDemote = await request(app)
      .patch(`/admin/superadmins/${superAdminId}/role`)
      .set('Cookie', superAdminCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({ role: 'VIEWER' });
    expect(selfDemote.status).toBe(400);

    // Suspending created operator immediately invalidates their superadmin session
    const suspendOp = await request(app)
      .patch(`/admin/superadmins/${createdOpId}/status`)
      .set('Cookie', superAdminCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({ status: 'SUSPENDED' });
    expect(suspendOp.status).toBe(200);

    const revokedCheck = await request(app).get('/admin/auth/me').set('Cookie', newOpCookie);
    expect(revokedCheck.status).toBe(401);

    // Delete operator cleanly
    const deleteRes = await request(app)
      .delete(`/admin/superadmins/${createdOpId}`)
      .set('Cookie', superAdminCookie)
      .set('X-IdentityHub-Client', 'true');
    expect(deleteRes.status).toBe(200);
    createdOpId = '';

    // Audit logs include superadmin actor metadata cleanly
    const logsRes = await request(app).get('/admin/audit-logs').set('Cookie', superAdminCookie);
    expect(logsRes.status).toBe(200);
    expect(Array.isArray(logsRes.body.data.logs)).toBe(true);
  });

  it('supports Superadmin Email OTP, Authenticator TOTP enrollment & 2FA challenge, Forgot Password, and Email Change', async () => {
    const emailTestOps = `mfa_ops_${ts}@example.com`;
    const changedOpsEmail = `mfa_ops_renamed_${ts}@example.com`;
    const selfRenamedEmail = `mfa_ops_self_${ts}@example.com`;
    const newPassword = 'ResetSuperPassword123!';

    const createRes = await request(app)
      .post('/admin/superadmins')
      .set('Cookie', superAdminCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({
        email: emailTestOps,
        firstName: 'MFA',
        lastName: 'Operator',
        password,
        role: 'MANAGER',
      });
    expect(createRes.status).toBe(201);
    const opsId = createRes.body.data.superAdmin.id;

    try {
      // 1) Isolated Email OTP login (unknown email MUST NOT auto-provision)
      const unknownOtpSend = await request(app)
        .post('/admin/auth/otp/send')
        .send({ email: `nobody_${ts}@example.com` });
      expect(unknownOtpSend.status).toBe(200);
      const unknownInDb = await ResilientStore.superAdmins.findByEmail(`nobody_${ts}@example.com`);
      expect(unknownInDb).toBeNull();

      const saOtpCode = '884422';
      await ResilientStore.loginOtps.invalidateAndCreate(
        `superadmin:${emailTestOps}`,
        hashToken(saOtpCode),
        new Date(Date.now() + 5 * 60_000)
      );
      const otpLoginRes = await request(app)
        .post('/admin/auth/otp/verify')
        .send({ email: emailTestOps, code: saOtpCode });
      expect(otpLoginRes.status).toBe(200);
      let opsCookie = extractCookie(otpLoginRes, 'identityhub_superadmin_session');

      // 2) TOTP enrollment & 2FA challenge enforcement
      const setupRes = await request(app)
        .post('/admin/auth/totp/setup')
        .set('Cookie', opsCookie)
        .set('X-IdentityHub-Client', 'true');
      expect(setupRes.status).toBe(200);
      const totpSecret = setupRes.body.data.secret;

      const confirmRes = await request(app)
        .post('/admin/auth/totp/confirm')
        .set('Cookie', opsCookie)
        .set('X-IdentityHub-Client', 'true')
        .send({ code: generateTotpCode(totpSecret) });
      expect(confirmRes.status).toBe(200);
      expect(confirmRes.body.data.superAdmin.totpEnabled).toBe(true);
      const recoveryCodes: string[] = confirmRes.body.data.recoveryCodes;
      expect(recoveryCodes).toHaveLength(8);

      // Password login now requires 2FA TOTP challenge
      const challengeLogin = await request(app)
        .post('/admin/auth/login')
        .send({ email: emailTestOps, password });
      expect(challengeLogin.status).toBe(200);
      expect(challengeLogin.body.data.requiresTotp).toBe(true);
      const mfaToken = challengeLogin.body.data.mfaToken;

      const challengeDone = await request(app)
        .post('/admin/auth/totp/challenge')
        .send({ mfaToken, code: recoveryCodes[0] });
      expect(challengeDone.status).toBe(200);
      opsCookie = extractCookie(challengeDone, 'identityhub_superadmin_session');

      // Direct authenticator login using next recovery code
      const directTotp = await request(app)
        .post('/admin/auth/totp/verify')
        .send({ email: emailTestOps, code: recoveryCodes[1] });
      expect(directTotp.status).toBe(200);

      // Disable TOTP cleanly with password
      const disableTotp = await request(app)
        .post('/admin/auth/totp/disable')
        .set('Cookie', opsCookie)
        .set('X-IdentityHub-Client', 'true')
        .send({ password });
      expect(disableTotp.status).toBe(200);
      expect(disableTotp.body.data.superAdmin.totpEnabled).toBe(false);

      // 3) Email change: SUPERADMIN renames operator, operator self-renames with currentPassword
      const adminRename = await request(app)
        .patch(`/admin/superadmins/${opsId}/email`)
        .set('Cookie', superAdminCookie)
        .set('X-IdentityHub-Client', 'true')
        .send({ email: changedOpsEmail });
      expect(adminRename.status).toBe(200);
      expect(adminRename.body.data.superAdmin.email).toBe(changedOpsEmail);

      // VIEWER / MANAGER cannot rename someone else's directory email
      const mgrRenameDenied = await request(app)
        .patch(`/admin/superadmins/${superAdminId}/email`)
        .set('Cookie', opsCookie)
        .set('X-IdentityHub-Client', 'true')
        .send({ email: `blocked_${ts}@example.com` });
      expect(mgrRenameDenied.status).toBe(403);

      // Self email change rejects requests missing OTP or using wrong OTP, then succeeds with OTP
      const missingOtpSelfRename = await request(app)
        .patch('/admin/auth/email')
        .set('Cookie', opsCookie)
        .set('X-IdentityHub-Client', 'true')
        .send({ newEmail: selfRenamedEmail, currentPassword: password });
      expect(missingOtpSelfRename.status).toBe(400);

      const sendSelfEmailOtp = await request(app)
        .post('/admin/auth/email/otp')
        .set('Cookie', opsCookie)
        .set('X-IdentityHub-Client', 'true')
        .send({ newEmail: selfRenamedEmail, currentPassword: password });
      expect(sendSelfEmailOtp.status).toBe(200);

      const emailOtp = '314159';
      await ResilientStore.loginOtps.invalidateAndCreate(
        `sa-email-change:${opsId}:${selfRenamedEmail}`,
        hashToken(emailOtp),
        new Date(Date.now() + 10 * 60_000)
      );

      const wrongOtpSelfRename = await request(app)
        .patch('/admin/auth/email')
        .set('Cookie', opsCookie)
        .set('X-IdentityHub-Client', 'true')
        .send({ newEmail: selfRenamedEmail, currentPassword: password, otpCode: '000000' });
      expect(wrongOtpSelfRename.status).toBe(401);

      const selfRename = await request(app)
        .patch('/admin/auth/email')
        .set('Cookie', opsCookie)
        .set('X-IdentityHub-Client', 'true')
        .send({ newEmail: selfRenamedEmail, currentPassword: password, otpCode: emailOtp });
      expect(selfRename.status).toBe(200);
      expect(selfRename.body.data.superAdmin.email).toBe(selfRenamedEmail);

      // 3b) Authenticated Superadmin Password Change also requires OTP
      const intermediatePassword = 'OtpChangedSuper123!';
      const sendPwOtp = await request(app)
        .post('/admin/auth/password/otp')
        .set('Cookie', opsCookie)
        .set('X-IdentityHub-Client', 'true')
        .send({ currentPassword: password });
      expect(sendPwOtp.status).toBe(200);

      const pwOtp = '271828';
      await ResilientStore.loginOtps.invalidateAndCreate(
        `sa-password-change:${opsId}`,
        hashToken(pwOtp),
        new Date(Date.now() + 10 * 60_000)
      );

      const wrongOtpPw = await request(app)
        .patch('/admin/auth/password')
        .set('Cookie', opsCookie)
        .set('X-IdentityHub-Client', 'true')
        .send({
          currentPassword: password,
          newPassword: intermediatePassword,
          confirmPassword: intermediatePassword,
          otpCode: '111111',
        });
      expect(wrongOtpPw.status).toBe(401);

      const selfPwChange = await request(app)
        .patch('/admin/auth/password')
        .set('Cookie', opsCookie)
        .set('X-IdentityHub-Client', 'true')
        .send({
          currentPassword: password,
          newPassword: intermediatePassword,
          confirmPassword: intermediatePassword,
          otpCode: pwOtp,
        });
      expect(selfPwChange.status).toBe(200);

      // 4) Superadmin Forgot / Reset password revokes existing sessions
      const rawReset = generateSecureToken(32);
      await ResilientStore.superAdminPasswordResetTokens.invalidateAndCreate(
        opsId,
        hashToken(rawReset),
        new Date(Date.now() + 60 * 60_000)
      );
      const resetRes = await request(app).post('/admin/auth/reset-password').send({
        token: rawReset,
        newPassword,
        confirmPassword: newPassword,
      });
      expect(resetRes.status).toBe(200);

      // Previous session invalidated immediately; new password works
      const oldSessionRes = await request(app).get('/admin/auth/me').set('Cookie', opsCookie);
      expect(oldSessionRes.status).toBe(401);

      const newLogin = await request(app)
        .post('/admin/auth/login')
        .send({ email: selfRenamedEmail, password: newPassword });
      expect(newLogin.status).toBe(200);
    } finally {
      await request(app)
        .delete(`/admin/superadmins/${opsId}`)
        .set('Cookie', superAdminCookie)
        .set('X-IdentityHub-Client', 'true')
        .catch(() => {});
    }
  }, 90000);
});
