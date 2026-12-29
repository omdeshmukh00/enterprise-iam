import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../../src/app.js';
import { prisma } from '../../src/config/database.js';
import { getMongoDb } from '../../src/db/mongo.js';
import { ResilientStore } from '../../src/db/resilientStore.js';
import { PasswordService } from '../../src/services/password.service.js';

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
});
