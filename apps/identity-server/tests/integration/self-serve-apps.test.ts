import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../../src/app.js';
import { prisma } from '../../src/config/database.js';
import { getMongoDb } from '../../src/db/mongo.js';
import { ResilientStore } from '../../src/db/resilientStore.js';
import { PasswordService } from '../../src/services/password.service.js';

describe('Self-Serve Developer Portal & Admin Organization Registry APIs', () => {
  const ts = Date.now();
  const devEmail = `selfserve_dev_${ts}@example.com`;
  const empEmail = `selfserve_emp_${ts}@example.com`;
  const password = 'StrongPassword123!';

  let devId = '';
  let empId = '';
  let devCookie = '';
  let createdOrgId = '';
  let createdServiceClientId = '';
  let createdPersonalClientId = '';

  beforeAll(async () => {
    const passwordHash = await PasswordService.hashPassword(password);
    const [dev, emp] = await Promise.all([
      ResilientStore.users.create({
        email: devEmail,
        passwordHash,
        firstName: 'Dev',
        lastName: 'Owner',
        role: 'USER',
        status: 'ACTIVE',
        emailVerified: true,
        emailVerifiedAt: new Date(),
      }),
      ResilientStore.users.create({
        email: empEmail,
        passwordHash,
        firstName: 'Emp',
        lastName: 'User',
        role: 'USER',
        status: 'ACTIVE',
        emailVerified: true,
        emailVerifiedAt: new Date(),
      }),
    ]);

    devId = dev.id;
    empId = emp.id;

    const db = await getMongoDb();
    if (db) {
      await db.collection('users').updateOne({ id: dev.id }, { $set: dev }, { upsert: true });
      await db.collection('users').updateOne({ id: emp.id }, { $set: emp }, { upsert: true });
    }

    const loginRes = await request(app).post('/auth/login').send({ email: devEmail, password });
    devCookie = loginRes.headers['set-cookie'][0].split(';')[0];
  }, 90000);

  afterAll(async () => {
    const db = await getMongoDb();
    if (db) {
      if (createdOrgId) {
        await db.collection('organizations').deleteMany({ id: createdOrgId });
        await db.collection('memberships').deleteMany({ organizationId: createdOrgId });
      }
      await db
        .collection('oauth_clients')
        .deleteMany({ clientId: { $in: [createdServiceClientId, createdPersonalClientId].filter(Boolean) } });
      await db.collection('users').deleteMany({ id: { $in: [devId, empId] } });
    }

    try {
      await prisma.oAuthClient.deleteMany({
        where: { clientId: { in: [createdServiceClientId, createdPersonalClientId].filter(Boolean) } },
      });
      if (createdOrgId) {
        await prisma.organization.deleteMany({ where: { id: createdOrgId } });
      }
      await prisma.user.deleteMany({ where: { id: { in: [devId, empId] } } });
    } catch {
      // Ignore transient cleanup failure
    }
    await prisma.$disconnect();
  }, 30000);

  it('creates B2B Organization Suite + Personal Project, updates branding & employee permissions', async () => {
    const orgSlug = `acme-${ts}`;
    const suiteRes = await request(app)
      .post('/api/user/apps')
      .set('Cookie', devCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({
        kind: 'ORGANIZATION_SUITE',
        name: `Acme Suite ${ts}`,
        slug: orgSlug,
        primaryColor: '#06B6D4',
        loginTitle: 'Sign in to Acme',
        requireMfa: false,
        services: [
          {
            name: 'Acme HRM',
            serviceKey: 'hrm',
            redirectUri: 'http://localhost:5174/api/auth/callback',
            clientType: 'CONFIDENTIAL',
          },
        ],
      });

    expect(suiteRes.status).toBe(201);
    expect(suiteRes.body.data.organization.slug).toBe(orgSlug);
    expect(suiteRes.body.data.organization.services).toHaveLength(1);
    createdOrgId = suiteRes.body.data.organization.id;
    createdServiceClientId = suiteRes.body.data.organization.services[0].clientId;
    expect(suiteRes.body.data.clientSecrets[createdServiceClientId]).toMatch(/^ih_sec_/);

    const personalRes = await request(app)
      .post('/api/user/apps')
      .set('Cookie', devCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({
        kind: 'PERSONAL_APP',
        name: `Solo App ${ts}`,
        redirectUri: 'http://localhost:4000/callback',
        allowedScopes: ['openid', 'profile', 'email'],
        clientType: 'CONFIDENTIAL',
      });

    expect(personalRes.status).toBe(201);
    createdPersonalClientId = personalRes.body.data.app.clientId;
    expect(personalRes.body.data.clientSecret).toMatch(/^ih_sec_/);

    // Branding update
    const brandRes = await request(app)
      .patch(`/api/user/apps/${createdOrgId}/branding`)
      .set('Cookie', devCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({ primaryColor: '#2563EB', loginTitle: 'Updated Acme Portal' });

    expect(brandRes.status).toBe(200);
    expect(brandRes.body.data.organization.primaryColor).toBe('#2563EB');

    // Assign employee & update allowedServices
    const addEmpRes = await request(app)
      .post(`/api/user/orgs/${createdOrgId}/employees`)
      .set('Cookie', devCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({ email: empEmail, role: 'MEMBER', department: 'People', allowedServices: ['main'] });

    expect(addEmpRes.status).toBe(201);

    const permRes = await request(app)
      .patch(`/api/user/orgs/${createdOrgId}/employees/${empId}/services`)
      .set('Cookie', devCookie)
      .set('X-IdentityHub-Client', 'true')
      .send({ allowedServices: ['main', 'hrm'], department: 'People Ops' });

    expect(permRes.status).toBe(200);
    expect(permRes.body.data.membership.allowedServices).toEqual(['main', 'hrm']);

    // Fetch developer apps overview
    const listRes = await request(app).get('/api/user/apps').set('Cookie', devCookie);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.organizationSuites.some((o: { id: string }) => o.id === createdOrgId)).toBe(
      true
    );
    expect(
      listRes.body.data.personalApps.some(
        (p: { clientId: string }) => p.clientId === createdPersonalClientId
      )
    ).toBe(true);

    // Regular developer USER must be denied isolated superadmin /admin/organizations
    const adminDeniedRes = await request(app).get('/admin/organizations').set('Cookie', devCookie);
    expect(adminDeniedRes.status).toBe(401);
  }, 90000);
});
