import crypto from 'crypto';
import fs from 'fs';
import { PrismaClient } from '@prisma/client';
import { MongoClient } from 'mongodb';
import argon2 from 'argon2';
import dotenv from 'dotenv';
import path from 'path';

// Load identity server environment configuration
dotenv.config({ path: path.resolve(process.cwd(), 'apps/identity-server/.env') });

function buildSeedDbUrl(): string | undefined {
  const raw = (process.env.DATABASE_URL || process.env.DIRECT_URL || '').trim();
  if (!raw) return undefined;
  const sep = raw.includes('?') ? '&' : '?';
  const extras: string[] = [];
  if (!raw.includes('connect_timeout=')) extras.push('connect_timeout=30');
  if (!raw.includes('pool_timeout=')) extras.push('pool_timeout=30');
  return extras.length > 0 ? `${raw}${sep}${extras.join('&')}` : raw;
}

function sha256(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex');
}

function maskSecret(raw: string): string {
  const tail = raw.slice(-4);
  return `${raw.slice(0, 12)}••••••••${tail}`;
}

const seedDbUrl = buildSeedDbUrl();
const prisma = new PrismaClient(
  seedDbUrl ? { datasources: { db: { url: seedDbUrl } } } : undefined
);

async function seedDatabase() {
  const superAdminEmail = (
    process.env.INITIAL_SUPERADMIN_EMAIL ||
    process.env.INITIAL_ADMIN_EMAIL ||
    'admin@example.com'
  )
    .toLowerCase()
    .trim();
  const superAdminPassword =
    process.env.INITIAL_SUPERADMIN_PASSWORD ||
    process.env.INITIAL_ADMIN_PASSWORD ||
    'ChangeMeImmediately';

  const adminEmail = (process.env.INITIAL_ADMIN_EMAIL || 'admin@example.com').toLowerCase().trim();
  const adminPassword = process.env.INITIAL_ADMIN_PASSWORD || 'ChangeMeImmediately';

  const memoryCost = parseInt(process.env.ARGON2_MEMORY_COST || '65536', 10);
  const timeCost = parseInt(process.env.ARGON2_TIME_COST || '3', 10);
  const parallelism = parseInt(process.env.ARGON2_PARALLELISM || '1', 10);

  console.log('--- IdentityHub V2 Dual-DB Seed (PostgreSQL + MongoDB) ---');
  console.log(`Isolated Superadmin Portal (:3000) bootstrap SUPERADMIN: ${superAdminEmail}`);
  console.log(`Developer Portal (:3002) owner user: ${adminEmail}`);

  const hashOpts = {
    type: argon2.argon2id,
    memoryCost,
    timeCost,
    parallelism,
  } as const;

  const [superAdminPasswordHash, adminPasswordHash, neonAdminHash, neonEmployeeHash, orgAMemberHash] =
    await Promise.all([
      argon2.hash(superAdminPassword, hashOpts),
      argon2.hash(adminPassword, hashOpts),
      argon2.hash('NeonAdmin123!', hashOpts),
      argon2.hash('NeonUser123!', hashOpts),
      argon2.hash('OrgMember123!', hashOpts),
    ]);

  // 0. Seed ONLY ONE Superadmin in isolated `superadmin_users` directory (:3000 portal)
  const superAdminUser = await prisma.superAdminUser.upsert({
    where: { email: superAdminEmail },
    update: {
      role: 'SUPERADMIN',
      status: 'ACTIVE',
      passwordHash: superAdminPasswordHash,
    },
    create: {
      email: superAdminEmail,
      passwordHash: superAdminPasswordHash,
      firstName: 'Om',
      lastName: 'Deshmukh',
      role: 'SUPERADMIN',
      status: 'ACTIVE',
    },
  });

  // 1. Seed Regular Users (`users` directory — strictly separated from `superadmin_users`)
  await prisma.user.updateMany({
    where: { username: 'om', email: { not: adminEmail } },
    data: { username: null },
  });

  const adminUser = await prisma.user.upsert({
    where: { email: adminEmail },
    update: {
      username: 'om',
      role: 'USER',
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
      passwordHash: adminPasswordHash,
    },
    create: {
      email: adminEmail,
      username: 'om',
      passwordHash: adminPasswordHash,
      firstName: 'Om',
      lastName: 'Deshmukh',
      role: 'USER',
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
    },
  });

  const neonAdminUser = await prisma.user.upsert({
    where: { email: 'neon.admin@neon.example.com' },
    update: {
      username: 'neonadmin',
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
      passwordHash: neonAdminHash,
    },
    create: {
      email: 'neon.admin@neon.example.com',
      username: 'neonadmin',
      passwordHash: neonAdminHash,
      firstName: 'Nova',
      lastName: 'Admin',
      role: 'USER',
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
    },
  });

  // Employee X: Management / Finance -> allowed: main, finance (NO hrm)
  const neonFinanceUser = await prisma.user.upsert({
    where: { email: 'finance@neon.example.com' },
    update: {
      username: 'employeex',
      firstName: 'Employee',
      lastName: 'X',
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
      passwordHash: neonEmployeeHash,
    },
    create: {
      email: 'finance@neon.example.com',
      username: 'employeex',
      passwordHash: neonEmployeeHash,
      firstName: 'Employee',
      lastName: 'X',
      role: 'USER',
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
    },
  });

  // Employee Y: HR -> allowed: main, hrm (NO finance)
  const neonHrmUser = await prisma.user.upsert({
    where: { email: 'hrm@neon.example.com' },
    update: {
      username: 'employeey',
      firstName: 'Employee',
      lastName: 'Y',
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
      passwordHash: neonEmployeeHash,
    },
    create: {
      email: 'hrm@neon.example.com',
      username: 'employeey',
      passwordHash: neonEmployeeHash,
      firstName: 'Employee',
      lastName: 'Y',
      role: 'USER',
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
    },
  });

  const financeUser = await prisma.user.upsert({
    where: { email: 'finance@orga.example.com' },
    update: {
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
      passwordHash: orgAMemberHash,
    },
    create: {
      email: 'finance@orga.example.com',
      passwordHash: orgAMemberHash,
      firstName: 'Maya',
      lastName: 'Finance',
      role: 'USER',
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
    },
  });

  const hrUser = await prisma.user.upsert({
    where: { email: 'hr@orga.example.com' },
    update: {
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
      passwordHash: orgAMemberHash,
    },
    create: {
      email: 'hr@orga.example.com',
      passwordHash: orgAMemberHash,
      firstName: 'Liam',
      lastName: 'HR',
      role: 'USER',
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
    },
  });
  console.log(`✔ Seeded users synced (System Admin=${adminUser.email}, Neon Admin, Employee X, Employee Y).`);

  // 2. Seed B2B Application: Neon + Environments + AuthConfig + Branding + Organization
  const neonApp = await prisma.application.upsert({
    where: { slug: 'neon' },
    update: {
      ownerUserId: adminUser.id,
      name: 'Neon',
      applicationType: 'B2B',
      isActive: true,
    },
    create: {
      ownerUserId: adminUser.id,
      name: 'Neon',
      slug: 'neon',
      applicationType: 'B2B',
      isActive: true,
    },
  });

  const neonDevEnv = await prisma.applicationEnvironment.upsert({
    where: { applicationId_name: { applicationId: neonApp.id, name: 'Development' } },
    update: { slug: 'dev', domain: 'localhost:5173', isActive: true },
    create: {
      applicationId: neonApp.id,
      name: 'Development',
      slug: 'dev',
      domain: 'localhost:5173',
      isActive: true,
    },
  });

  const neonProdEnv = await prisma.applicationEnvironment.upsert({
    where: { applicationId_name: { applicationId: neonApp.id, name: 'Production' } },
    update: { slug: 'prod', isActive: true },
    create: {
      applicationId: neonApp.id,
      name: 'Production',
      slug: 'prod',
      isActive: true,
    },
  });

  const neonAuthConfig = await prisma.applicationAuthenticationConfig.upsert({
    where: { applicationId: neonApp.id },
    update: {
      identifiersEmail: true,
      identifiersUsername: true,
      methodPassword: true,
      methodEmailOtp: true,
      methodAuthenticator: true,
      methodGoogle: true,
      mfaEnabled: true,
      mfaRequired: false,
    },
    create: {
      applicationId: neonApp.id,
      identifiersEmail: true,
      identifiersUsername: true,
      methodPassword: true,
      methodEmailOtp: true,
      methodAuthenticator: true,
      methodGoogle: true,
      mfaEnabled: true,
      mfaRequired: false,
    },
  });

  const neonOrg = await prisma.organization.upsert({
    where: { slug: 'neon' },
    update: {
      applicationId: neonApp.id,
      name: 'Neon',
      primaryColor: '#6C47FF',
      loginTitle: 'Sign in to Neon',
      requireMfa: false,
      isActive: true,
    },
    create: {
      applicationId: neonApp.id,
      name: 'Neon',
      slug: 'neon',
      primaryColor: '#6C47FF',
      loginTitle: 'Sign in to Neon',
      requireMfa: false,
      isActive: true,
    },
  });

  const neonAppBranding = await prisma.applicationBranding.upsert({
    where: { applicationId: neonApp.id },
    update: {
      appName: 'Neon',
      orgName: 'Neon',
      primaryColor: '#6C47FF',
      buttonColor: '#6C47FF',
      cardTitle: 'Sign in to Neon',
      cardSubtitle: 'Welcome back! Sign in to continue.',
      backgroundColor: '#F6F6F6',
      borderRadius: '12px',
      allowSignup: true,
      allowForgotPassword: true,
    },
    create: {
      applicationId: neonApp.id,
      appName: 'Neon',
      orgName: 'Neon',
      primaryColor: '#6C47FF',
      buttonColor: '#6C47FF',
      cardTitle: 'Sign in to Neon',
      cardSubtitle: 'Welcome back! Sign in to continue.',
      backgroundColor: '#F6F6F6',
      borderRadius: '12px',
      allowSignup: true,
      allowForgotPassword: true,
    },
  });

  const neonOrgBranding = await prisma.applicationBranding.upsert({
    where: { organizationId: neonOrg.id },
    update: {
      appName: 'Neon',
      orgName: 'Neon',
      primaryColor: '#6C47FF',
      buttonColor: '#6C47FF',
      cardTitle: 'Sign in to Neon',
      cardSubtitle: 'Welcome back! Sign in to continue.',
      backgroundColor: '#F6F6F6',
      borderRadius: '12px',
      allowSignup: true,
      allowForgotPassword: true,
    },
    create: {
      organizationId: neonOrg.id,
      appName: 'Neon',
      orgName: 'Neon',
      primaryColor: '#6C47FF',
      buttonColor: '#6C47FF',
      cardTitle: 'Sign in to Neon',
      cardSubtitle: 'Welcome back! Sign in to continue.',
      backgroundColor: '#F6F6F6',
      borderRadius: '12px',
      allowSignup: true,
      allowForgotPassword: true,
    },
  });

  // 3. Seed Consumer Example Application: Consumer Demo App (:5176)
  const consumerApp = await prisma.application.upsert({
    where: { slug: 'consumer-demo' },
    update: {
      ownerUserId: adminUser.id,
      name: 'Consumer Demo App',
      applicationType: 'CONSUMER',
      isActive: true,
    },
    create: {
      ownerUserId: adminUser.id,
      name: 'Consumer Demo App',
      slug: 'consumer-demo',
      applicationType: 'CONSUMER',
      isActive: true,
    },
  });

  const consumerDevEnv = await prisma.applicationEnvironment.upsert({
    where: { applicationId_name: { applicationId: consumerApp.id, name: 'Development' } },
    update: { slug: 'dev', domain: 'localhost:5176', isActive: true },
    create: {
      applicationId: consumerApp.id,
      name: 'Development',
      slug: 'dev',
      domain: 'localhost:5176',
      isActive: true,
    },
  });

  const consumerAuthConfig = await prisma.applicationAuthenticationConfig.upsert({
    where: { applicationId: consumerApp.id },
    update: {
      identifiersEmail: true,
      identifiersUsername: true,
      methodPassword: true,
      methodEmailOtp: true,
      methodAuthenticator: true,
      methodGoogle: false,
      mfaEnabled: true,
      mfaRequired: false,
    },
    create: {
      applicationId: consumerApp.id,
      identifiersEmail: true,
      identifiersUsername: true,
      methodPassword: true,
      methodEmailOtp: true,
      methodAuthenticator: true,
      methodGoogle: false,
      mfaEnabled: true,
      mfaRequired: false,
    },
  });

  const consumerBranding = await prisma.applicationBranding.upsert({
    where: { applicationId: consumerApp.id },
    update: {
      appName: 'Consumer Demo App',
      primaryColor: '#6C47FF',
      buttonColor: '#6C47FF',
      cardTitle: 'Sign in to Consumer Demo App',
      cardSubtitle: 'Welcome back! Sign in to your personal workspace.',
      backgroundColor: '#F6F6F6',
      borderRadius: '12px',
      allowSignup: true,
      allowForgotPassword: true,
    },
    create: {
      applicationId: consumerApp.id,
      appName: 'Consumer Demo App',
      primaryColor: '#6C47FF',
      buttonColor: '#6C47FF',
      cardTitle: 'Sign in to Consumer Demo App',
      cardSubtitle: 'Welcome back! Sign in to your personal workspace.',
      backgroundColor: '#F6F6F6',
      borderRadius: '12px',
      allowSignup: true,
      allowForgotPassword: true,
    },
  });

  // 4. Seed Legacy Org A (Om is plain MEMBER here to prove Dual-Role non-escalation)
  const orgA = await prisma.organization.upsert({
    where: { slug: 'org-a' },
    update: {
      name: 'Org A Enterprise',
      primaryColor: '#6C47FF',
      loginTitle: 'Sign in to Org A Workspace',
      requireMfa: false,
      isActive: true,
    },
    create: {
      name: 'Org A Enterprise',
      slug: 'org-a',
      primaryColor: '#6C47FF',
      loginTitle: 'Sign in to Org A Workspace',
      requireMfa: false,
      isActive: true,
    },
  });
  console.log(`✔ Applications & Organizations synced: ${neonApp.name}, ${consumerApp.name}, ${orgA.name}`);

  // 5. Seed Memberships & Service Permissions
  const membershipsData = [
    {
      userId: adminUser.id,
      organizationId: neonOrg.id,
      role: 'OWNER' as const,
      permissions: [],
      department: 'Management',
      allowedServices: ['main', 'hrm', 'finance'],
    },
    {
      userId: neonAdminUser.id,
      organizationId: neonOrg.id,
      role: 'ADMIN' as const,
      permissions: [],
      department: 'Platform & IT',
      allowedServices: ['main', 'hrm', 'finance'],
    },
    {
      userId: neonFinanceUser.id,
      organizationId: neonOrg.id,
      role: 'MEMBER' as const,
      permissions: [],
      department: 'Finance',
      allowedServices: ['main', 'finance'],
    },
    {
      userId: neonHrmUser.id,
      organizationId: neonOrg.id,
      role: 'MEMBER' as const,
      permissions: [],
      department: 'Human Resources',
      allowedServices: ['main', 'hrm'],
    },
    {
      userId: adminUser.id,
      organizationId: orgA.id,
      role: 'MEMBER' as const,
      permissions: [],
      department: 'Advisory',
      allowedServices: ['finance'],
    },
    {
      userId: financeUser.id,
      organizationId: orgA.id,
      role: 'MEMBER' as const,
      permissions: [],
      department: 'Finance',
      allowedServices: ['finance'],
    },
    {
      userId: hrUser.id,
      organizationId: orgA.id,
      role: 'MEMBER' as const,
      permissions: [],
      department: 'Human Resources',
      allowedServices: ['hr'],
    },
  ];

  const syncedMemberships = [];
  for (const m of membershipsData) {
    const saved = await prisma.membership.upsert({
      where: {
        userId_organizationId: {
          userId: m.userId,
          organizationId: m.organizationId,
        },
      },
      update: {
        role: m.role,
        department: m.department,
        allowedServices: m.allowedServices,
      },
      create: m,
    });
    syncedMemberships.push(saved);
  }

  // 6. Seed OAuth Clients + Services + Per-Client Credentials
  const neonDemoEnvPath = path.resolve(process.cwd(), 'apps/neon-demo/.env');
  const existingEnvText = fs.existsSync(neonDemoEnvPath) ? fs.readFileSync(neonDemoEnvPath, 'utf8') : '';
  const readEnvKey = (key: string): string | undefined => {
    const m = existingEnvText.match(new RegExp(`^${key}=(.+)$`, 'm'));
    return m?.[1]?.trim();
  };

  const rawSecrets: Record<string, string> = {};
  const secretDefs = [
    { clientId: 'neon-main', envKey: 'IAM_SECRET_KEY_MAIN' },
    { clientId: 'neon-hrm', envKey: 'IAM_SECRET_KEY_HRM' },
    { clientId: 'neon-finance', envKey: 'IAM_SECRET_KEY_FINANCE' },
    { clientId: 'consumer-notes', envKey: 'IAM_SECRET_KEY_CONSUMER' },
  ];

  for (const def of secretDefs) {
    const existingCredCount = await prisma.applicationCredential.count({
      where: { clientId: def.clientId, isActive: true, revokedAt: null },
    });
    const envVal = process.env[def.envKey] || readEnvKey(def.envKey);
    if (envVal && envVal.startsWith('ih_sk_')) {
      rawSecrets[def.clientId] = envVal;
    } else if (existingCredCount === 0) {
      rawSecrets[def.clientId] = `ih_sk_test_${crypto.randomBytes(24).toString('hex')}`;
    }
  }

  const clientsData = [
    {
      clientId: 'identityhub-web',
      appname: null,
      name: 'IdentityHub Console',
      clientType: 'PUBLIC',
      redirectUris: [
        'http://localhost:3000/api/auth/callback',
        'http://localhost:3001/api/auth/callback',
        'http://localhost:3002/api/auth/callback',
      ],
      logoutUris: ['http://localhost:3000', 'http://localhost:3001', 'http://localhost:3002'],
      allowedScopes: ['openid', 'profile', 'email', 'admin'],
      isActive: true,
      isFirstParty: true,
      organizationId: null,
      applicationId: null,
      environmentId: null,
      ownerUserId: adminUser.id,
      clientSecretHash: null,
    },
    {
      clientId: 'neon-main',
      appname: 'NEON-MAIN',
      name: 'Neon Employee Portal',
      clientType: 'CONFIDENTIAL',
      redirectUris: ['http://localhost:5173/api/auth/callback'],
      logoutUris: ['http://localhost:5173'],
      allowedScopes: ['openid', 'profile', 'email'],
      isActive: true,
      isFirstParty: true,
      organizationId: neonOrg.id,
      applicationId: neonApp.id,
      environmentId: neonDevEnv.id,
      ownerUserId: adminUser.id,
      clientSecretHash: rawSecrets['neon-main'] ? sha256(rawSecrets['neon-main']) : undefined,
    },
    {
      clientId: 'neon-hrm',
      appname: 'NEON-HRM',
      name: 'Neon HRM',
      clientType: 'CONFIDENTIAL',
      redirectUris: ['http://localhost:5174/api/auth/callback'],
      logoutUris: ['http://localhost:5174'],
      allowedScopes: ['openid', 'profile', 'email'],
      isActive: true,
      isFirstParty: true,
      organizationId: neonOrg.id,
      applicationId: neonApp.id,
      environmentId: neonDevEnv.id,
      ownerUserId: adminUser.id,
      clientSecretHash: rawSecrets['neon-hrm'] ? sha256(rawSecrets['neon-hrm']) : undefined,
    },
    {
      clientId: 'neon-finance',
      appname: 'NEON-FINANCE',
      name: 'Neon Finance',
      clientType: 'CONFIDENTIAL',
      redirectUris: ['http://localhost:5175/api/auth/callback'],
      logoutUris: ['http://localhost:5175'],
      allowedScopes: ['openid', 'profile', 'email'],
      isActive: true,
      isFirstParty: true,
      organizationId: neonOrg.id,
      applicationId: neonApp.id,
      environmentId: neonDevEnv.id,
      ownerUserId: adminUser.id,
      clientSecretHash: rawSecrets['neon-finance'] ? sha256(rawSecrets['neon-finance']) : undefined,
    },
    {
      clientId: 'consumer-notes',
      appname: 'NOTES-APP',
      name: 'Consumer Demo App',
      clientType: 'CONFIDENTIAL',
      redirectUris: ['http://localhost:5176/api/auth/callback'],
      logoutUris: ['http://localhost:5176'],
      allowedScopes: ['openid', 'profile', 'email', 'offline_access'],
      isActive: true,
      isFirstParty: false,
      organizationId: null,
      applicationId: consumerApp.id,
      environmentId: consumerDevEnv.id,
      ownerUserId: adminUser.id,
      clientSecretHash: rawSecrets['consumer-notes'] ? sha256(rawSecrets['consumer-notes']) : undefined,
    },
    {
      clientId: 'org-a-finance',
      appname: null,
      name: 'Org A Finance Portal',
      clientType: 'PUBLIC',
      redirectUris: ['http://localhost:3001/api/auth/callback', 'http://localhost:4101/callback'],
      logoutUris: [],
      allowedScopes: ['openid', 'profile', 'email'],
      isActive: true,
      isFirstParty: true,
      organizationId: orgA.id,
      applicationId: null,
      environmentId: null,
      ownerUserId: adminUser.id,
      clientSecretHash: null,
    },
    {
      clientId: 'org-a-hr',
      appname: null,
      name: 'Org A HR Portal',
      clientType: 'PUBLIC',
      redirectUris: ['http://localhost:3002/api/auth/callback', 'http://localhost:4102/callback'],
      logoutUris: [],
      allowedScopes: ['openid', 'profile', 'email'],
      isActive: true,
      isFirstParty: true,
      organizationId: orgA.id,
      applicationId: null,
      environmentId: null,
      ownerUserId: adminUser.id,
      clientSecretHash: null,
    },
  ];

  const syncedClients = [];
  for (const c of clientsData) {
    const updatePayload: Record<string, any> = {
      appname: c.appname,
      name: c.name,
      clientType: c.clientType,
      redirectUris: c.redirectUris,
      logoutUris: c.logoutUris,
      allowedScopes: c.allowedScopes,
      isActive: c.isActive,
      isFirstParty: c.isFirstParty,
      organizationId: c.organizationId,
      applicationId: c.applicationId,
      environmentId: c.environmentId,
      ownerUserId: c.ownerUserId,
    };
    if (c.clientSecretHash) {
      updatePayload.clientSecretHash = c.clientSecretHash;
    }

    const saved = await prisma.oAuthClient.upsert({
      where: { clientId: c.clientId },
      update: updatePayload,
      create: {
        clientId: c.clientId,
        appname: c.appname,
        name: c.name,
        clientType: c.clientType,
        redirectUris: c.redirectUris,
        logoutUris: c.logoutUris,
        allowedScopes: c.allowedScopes,
        isActive: c.isActive,
        isFirstParty: c.isFirstParty,
        organizationId: c.organizationId,
        applicationId: c.applicationId,
        environmentId: c.environmentId,
        ownerUserId: c.ownerUserId,
        clientSecretHash: c.clientSecretHash ?? null,
      },
    });
    syncedClients.push(saved);
  }

  // Ensure credentials exist in application_credentials table for any newly generated rawSecrets
  const syncedCredentials = [];
  for (const [clientId, rawSecret] of Object.entries(rawSecrets)) {
    const hash = sha256(rawSecret);
    const cred = await prisma.applicationCredential.upsert({
      where: { secretHash: hash },
      update: { isActive: true, revokedAt: null },
      create: {
        clientId,
        environmentId: clientId === 'consumer-notes' ? consumerDevEnv.id : neonDevEnv.id,
        name: 'Default Seed Secret',
        secretPrefix: rawSecret.slice(0, 14),
        secretMask: maskSecret(rawSecret),
        secretHash: hash,
        isActive: true,
        createdByUserId: adminUser.id,
      },
    });
    syncedCredentials.push(cred);
  }

  // Write gitignored apps/neon-demo/.env if new secrets were generated and not yet written
  if (Object.keys(rawSecrets).length > 0 && fs.existsSync(path.dirname(neonDemoEnvPath))) {
    const mergedEnvLines = [
      `IDENTITY_SERVER_URL=http://localhost:5000`,
      `WEB_URL=http://localhost:3001`,
      `DASHBOARD_URL=http://localhost:3002`,
      `IAM_SECRET_KEY_MAIN=${rawSecrets['neon-main'] || readEnvKey('IAM_SECRET_KEY_MAIN') || ''}`,
      `IAM_IDENTITY_URL_MAIN=http://localhost:5000/oauth/authorize?appname=NEON-MAIN`,
      `IAM_SECRET_KEY_HRM=${rawSecrets['neon-hrm'] || readEnvKey('IAM_SECRET_KEY_HRM') || ''}`,
      `IAM_IDENTITY_URL_HRM=http://localhost:5000/oauth/authorize?appname=NEON-HRM`,
      `IAM_SECRET_KEY_FINANCE=${rawSecrets['neon-finance'] || readEnvKey('IAM_SECRET_KEY_FINANCE') || ''}`,
      `IAM_IDENTITY_URL_FINANCE=http://localhost:5000/oauth/authorize?appname=NEON-FINANCE`,
      `IAM_SECRET_KEY_CONSUMER=${rawSecrets['consumer-notes'] || readEnvKey('IAM_SECRET_KEY_CONSUMER') || ''}`,
      `IAM_IDENTITY_URL_CONSUMER=http://localhost:5000/oauth/authorize?appname=NOTES-APP`,
    ];
    fs.writeFileSync(neonDemoEnvPath, `${mergedEnvLines.join('\n')}\n`, 'utf8');
    console.log('✔ Updated gitignored apps/neon-demo/.env with active seed service credentials.');
  }

  // 7. Seed Neon Services & Explicit ServiceAccess Matrix
  const serviceDefs = [
    {
      serviceKey: 'main',
      appname: 'NEON-MAIN',
      oauthClientId: 'neon-main',
      name: 'Neon Employee Portal',
      appUrl: 'http://localhost:5173',
    },
    {
      serviceKey: 'hrm',
      appname: 'NEON-HRM',
      oauthClientId: 'neon-hrm',
      name: 'Neon HRM',
      appUrl: 'http://localhost:5174',
    },
    {
      serviceKey: 'finance',
      appname: 'NEON-FINANCE',
      oauthClientId: 'neon-finance',
      name: 'Neon Finance',
      appUrl: 'http://localhost:5175',
    },
  ];

  const syncedServices = [];
  for (const s of serviceDefs) {
    const srv = await prisma.service.upsert({
      where: { organizationId_serviceKey: { organizationId: neonOrg.id, serviceKey: s.serviceKey } },
      update: {
        applicationId: neonApp.id,
        oauthClientId: s.oauthClientId,
        name: s.name,
        appname: s.appname,
        appUrl: s.appUrl,
        logoutUrl: s.appUrl,
        isActive: true,
      },
      create: {
        organizationId: neonOrg.id,
        applicationId: neonApp.id,
        oauthClientId: s.oauthClientId,
        name: s.name,
        serviceKey: s.serviceKey,
        appname: s.appname,
        appUrl: s.appUrl,
        logoutUrl: s.appUrl,
        accessPolicy: 'RBAC',
        isActive: true,
      },
    });
    syncedServices.push(srv);
  }

  const neonMembers = syncedMemberships.filter((m) => m.organizationId === neonOrg.id);
  const syncedServiceAccesses = [];
  for (const member of neonMembers) {
    for (const srv of syncedServices) {
      const granted = member.allowedServices.includes(srv.serviceKey);
      const sa = await prisma.serviceAccess.upsert({
        where: { serviceId_userId: { serviceId: srv.id, userId: member.userId } },
        update: {
          membershipId: member.id,
          granted,
          revokedAt: granted ? null : new Date(),
        },
        create: {
          serviceId: srv.id,
          userId: member.userId,
          membershipId: member.id,
          granted,
          grantedByUserId: adminUser.id,
          revokedAt: granted ? null : new Date(),
        },
      });
      syncedServiceAccesses.push(sa);
    }
  }

  const seedAudit = await prisma.auditLog.create({
    data: {
      id: crypto.randomUUID(),
      actorUserId: adminUser.id,
      actorSuperAdminId: superAdminUser.id,
      action: 'DATABASE_SEEDED',
      resourceType: 'SYSTEM',
      status: 'SUCCESS',
      metadata: {
        adminEmail,
        superAdminEmail,
        orgs: [neonOrg.slug, orgA.slug],
        clients: syncedClients.map((c) => c.clientId),
      },
    },
  });

  // 8. Mirror ALL seeded V2 records into MongoDB Atlas failover store
  const mongoUri = (process.env.MONGODB_URI || '').trim();
  if (mongoUri) {
    const mongo = new MongoClient(mongoUri, { serverSelectionTimeoutMS: 5000 });
    try {
      await mongo.connect();
      const db = mongo.db();

      await db
        .collection('superadmin_users')
        .updateOne({ id: superAdminUser.id }, { $set: superAdminUser }, { upsert: true });

      for (const user of [
        adminUser,
        neonAdminUser,
        neonFinanceUser,
        neonHrmUser,
        financeUser,
        hrUser,
      ]) {
        await db.collection('users').updateOne({ id: user.id }, { $set: user }, { upsert: true });
      }
      for (const appDoc of [neonApp, consumerApp]) {
        await db.collection('applications').updateOne({ id: appDoc.id }, { $set: appDoc }, { upsert: true });
      }
      for (const envDoc of [neonDevEnv, neonProdEnv, consumerDevEnv]) {
        await db.collection('application_environments').updateOne({ id: envDoc.id }, { $set: envDoc }, { upsert: true });
      }
      for (const cfgDoc of [neonAuthConfig, consumerAuthConfig]) {
        await db.collection('application_authentication_configs').updateOne({ applicationId: cfgDoc.applicationId }, { $set: cfgDoc }, { upsert: true });
      }
      for (const brDoc of [neonAppBranding, neonOrgBranding, consumerBranding]) {
        await db.collection('application_brandings').updateOne({ id: brDoc.id }, { $set: brDoc }, { upsert: true });
      }
      for (const org of [neonOrg, orgA]) {
        await db.collection('organizations').updateOne({ id: org.id }, { $set: org }, { upsert: true });
      }
      for (const m of syncedMemberships) {
        await db.collection('memberships').updateOne({ userId: m.userId, organizationId: m.organizationId }, { $set: m }, { upsert: true });
      }
      for (const cl of syncedClients) {
        await db.collection('oauth_clients').updateOne({ clientId: cl.clientId }, { $set: cl }, { upsert: true });
      }
      for (const cred of syncedCredentials) {
        await db.collection('application_credentials').updateOne({ id: cred.id }, { $set: cred }, { upsert: true });
      }
      for (const srv of syncedServices) {
        await db.collection('services').updateOne({ id: srv.id }, { $set: srv }, { upsert: true });
      }
      for (const sa of syncedServiceAccesses) {
        await db.collection('service_accesses').updateOne({ id: sa.id }, { $set: sa }, { upsert: true });
      }
      await db.collection('audit_logs').insertOne(seedAudit);
      console.log('✔ All V2 seeded documents mirrored cleanly to MongoDB.');
    } catch (err) {
      console.warn(
        'Warning: MongoDB mirror skipped during seed:',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      await mongo.close();
    }
  }

  console.log('V2 seed completed successfully.');
}

seedDatabase()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
