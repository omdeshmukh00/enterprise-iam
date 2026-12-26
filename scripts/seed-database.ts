import crypto from 'crypto';
import { PrismaClient } from '@prisma/client';
import { MongoClient } from 'mongodb';
import argon2 from 'argon2';
import dotenv from 'dotenv';
import path from 'path';

// Load identity server environment configuration
dotenv.config({ path: path.resolve(process.cwd(), 'apps/identity-server/.env') });

function buildSeedDbUrl(): string | undefined {
  const raw = (process.env.DIRECT_URL || process.env.DATABASE_URL || '').trim();
  if (!raw) return undefined;
  const sep = raw.includes('?') ? '&' : '?';
  const extras: string[] = [];
  if (!raw.includes('connect_timeout=')) extras.push('connect_timeout=30');
  if (!raw.includes('pool_timeout=')) extras.push('pool_timeout=30');
  return extras.length > 0 ? `${raw}${sep}${extras.join('&')}` : raw;
}

const seedDbUrl = buildSeedDbUrl();
const prisma = new PrismaClient(
  seedDbUrl ? { datasources: { db: { url: seedDbUrl } } } : undefined
);

async function seedDatabase() {
  const adminEmail = (process.env.INITIAL_ADMIN_EMAIL || 'admin@example.com').toLowerCase().trim();
  const adminPassword = process.env.INITIAL_ADMIN_PASSWORD || 'ChangeMeImmediately';

  const memoryCost = parseInt(process.env.ARGON2_MEMORY_COST || '65536', 10);
  const timeCost = parseInt(process.env.ARGON2_TIME_COST || '3', 10);
  const parallelism = parseInt(process.env.ARGON2_PARALLELISM || '1', 10);

  console.log('--- IdentityHub Dual-DB Seed (PostgreSQL + MongoDB) ---');
  console.log(`Target system admin email: ${adminEmail}`);

  // Ensure ownerUserId column exists even if direct port 5432 schema push is unavailable
  try {
    await prisma.$executeRawUnsafe(
      'ALTER TABLE "oauth_clients" ADD COLUMN IF NOT EXISTS "ownerUserId" TEXT'
    );
    await prisma.$executeRawUnsafe(
      'CREATE INDEX IF NOT EXISTS "oauth_clients_ownerUserId_idx" ON "oauth_clients"("ownerUserId")'
    );
  } catch (err) {
    console.warn(
      'Note: Skipped inline ownerUserId DDL ensure:',
      err instanceof Error ? err.message : String(err)
    );
  }

  const hashOpts = {
    type: argon2.argon2id,
    memoryCost,
    timeCost,
    parallelism,
  } as const;

  const [adminPasswordHash, neonAdminHash, neonEmployeeHash, orgAMemberHash] = await Promise.all([
    argon2.hash(adminPassword, hashOpts),
    argon2.hash('NeonAdmin123!', hashOpts),
    argon2.hash('NeonUser123!', hashOpts),
    argon2.hash('OrgMember123!', hashOpts),
  ]);

  // 1. Seed System Super-Admin
  const adminUser = await prisma.user.upsert({
    where: { email: adminEmail },
    update: {
      role: 'ADMIN',
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
      passwordHash: adminPasswordHash,
    },
    create: {
      email: adminEmail,
      passwordHash: adminPasswordHash,
      firstName: 'System',
      lastName: 'Administrator',
      role: 'ADMIN',
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
    },
  });
  console.log(`✔ System Admin synced: ${adminUser.email}`);

  // 2. Seed NEON-ORG Users (Org Admin, HRM Employee, Finance Employee)
  const neonAdminUser = await prisma.user.upsert({
    where: { email: 'neon.admin@neon.example.com' },
    update: {
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
      passwordHash: neonAdminHash,
    },
    create: {
      email: 'neon.admin@neon.example.com',
      passwordHash: neonAdminHash,
      firstName: 'Nova',
      lastName: 'Admin',
      role: 'USER',
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
    },
  });

  const neonHrmUser = await prisma.user.upsert({
    where: { email: 'hrm@neon.example.com' },
    update: {
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
      passwordHash: neonEmployeeHash,
    },
    create: {
      email: 'hrm@neon.example.com',
      passwordHash: neonEmployeeHash,
      firstName: 'Elena',
      lastName: 'HR',
      role: 'USER',
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
    },
  });

  const neonFinanceUser = await prisma.user.upsert({
    where: { email: 'finance@neon.example.com' },
    update: {
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
      passwordHash: neonEmployeeHash,
    },
    create: {
      email: 'finance@neon.example.com',
      passwordHash: neonEmployeeHash,
      firstName: 'Marcus',
      lastName: 'Finance',
      role: 'USER',
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
    },
  });

  // 3. Seed legacy Org A sample accounts for compatibility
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

  // 4. Seed NEON-ORG & Org A Organizations
  const neonOrg = await prisma.organization.upsert({
    where: { slug: 'neon-org' },
    update: {
      name: 'NEON-ORG',
      logoUrl: 'https://placehold.co/120x120/06b6d4/0f172a?text=NEON',
      primaryColor: '#06B6D4',
      loginTitle: 'Sign in to NEON-ORG',
      requireMfa: false,
      isActive: true,
    },
    create: {
      name: 'NEON-ORG',
      slug: 'neon-org',
      logoUrl: 'https://placehold.co/120x120/06b6d4/0f172a?text=NEON',
      primaryColor: '#06B6D4',
      loginTitle: 'Sign in to NEON-ORG',
      requireMfa: false,
      isActive: true,
    },
  });

  const orgA = await prisma.organization.upsert({
    where: { slug: 'org-a' },
    update: {
      name: 'Org A Enterprise',
      logoUrl: 'https://placehold.co/120x120/0ea5e9/ffffff?text=ORG+A',
      primaryColor: '#0EA5E9',
      loginTitle: 'Sign in to Org A Workspace',
      requireMfa: false,
      isActive: true,
    },
    create: {
      name: 'Org A Enterprise',
      slug: 'org-a',
      logoUrl: 'https://placehold.co/120x120/0ea5e9/ffffff?text=ORG+A',
      primaryColor: '#0EA5E9',
      loginTitle: 'Sign in to Org A Workspace',
      requireMfa: false,
      isActive: true,
    },
  });
  console.log(`✔ Organizations synced: ${neonOrg.name} (slug=${neonOrg.slug}), ${orgA.name}`);

  // 5. Seed Memberships & Service Permissions
  const membershipsData = [
    {
      userId: neonAdminUser.id,
      organizationId: neonOrg.id,
      role: 'OWNER' as const,
      permissions: [],
      department: 'Platform & IT',
      allowedServices: ['main', 'hrm', 'finance'],
    },
    {
      userId: adminUser.id,
      organizationId: neonOrg.id,
      role: 'ADMIN' as const,
      permissions: [],
      department: 'Executive',
      allowedServices: ['main', 'hrm', 'finance'],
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
      userId: neonFinanceUser.id,
      organizationId: neonOrg.id,
      role: 'MEMBER' as const,
      permissions: [],
      department: 'Finance & Treasury',
      allowedServices: ['main', 'finance'],
    },
    {
      userId: adminUser.id,
      organizationId: orgA.id,
      role: 'OWNER' as const,
      permissions: [],
      department: 'Executive',
      allowedServices: ['finance', 'hr', 'admin'],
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
  console.log(`✔ Synced ${syncedMemberships.length} organization memberships.`);

  // 6. Seed NEON-ORG Suite Apps (5173, 5174, 5175) & External Type-2 Apps (GitHub, Eraser.io, Whisperflow)
  const clientsData = [
    {
      clientId: 'identityhub-web',
      name: 'IdentityHub Console',
      clientType: 'PUBLIC',
      redirectUris: [
        'http://localhost:3000/api/auth/callback',
        'http://localhost:3001/api/auth/callback',
        'http://localhost:3002/api/auth/callback',
      ],
      allowedScopes: ['openid', 'profile', 'email', 'admin'],
      isActive: true,
      isFirstParty: true,
      organizationId: null,
      ownerUserId: adminUser.id,
    },
    {
      clientId: 'neon-main',
      name: 'NEON-ORG Main Dashboard',
      clientType: 'PUBLIC',
      redirectUris: ['http://localhost:5173/api/auth/callback'],
      allowedScopes: ['openid', 'profile', 'email'],
      isActive: true,
      isFirstParty: true,
      organizationId: neonOrg.id,
      ownerUserId: neonAdminUser.id,
    },
    {
      clientId: 'neon-hrm',
      name: 'NEON-ORG HRM App',
      clientType: 'PUBLIC',
      redirectUris: ['http://localhost:5174/api/auth/callback'],
      allowedScopes: ['openid', 'profile', 'email'],
      isActive: true,
      isFirstParty: true,
      organizationId: neonOrg.id,
      ownerUserId: neonAdminUser.id,
    },
    {
      clientId: 'neon-finance',
      name: 'NEON-ORG Finance App',
      clientType: 'PUBLIC',
      redirectUris: ['http://localhost:5175/api/auth/callback'],
      allowedScopes: ['openid', 'profile', 'email'],
      isActive: true,
      isFirstParty: true,
      organizationId: neonOrg.id,
      ownerUserId: neonAdminUser.id,
    },
    {
      clientId: 'github-demo',
      name: 'GitHub',
      clientType: 'PUBLIC',
      redirectUris: [
        'http://localhost:5173/api/auth/callback',
        'http://localhost:3002/api/auth/callback',
        'http://localhost:4001/callback',
      ],
      allowedScopes: ['openid', 'profile', 'email', 'offline_access'],
      isActive: true,
      isFirstParty: false,
      organizationId: null,
      ownerUserId: null,
    },
    {
      clientId: 'eraser-demo',
      name: 'Eraser.io',
      clientType: 'PUBLIC',
      redirectUris: [
        'http://localhost:5173/api/auth/callback',
        'http://localhost:3002/api/auth/callback',
      ],
      allowedScopes: ['openid', 'profile', 'email'],
      isActive: true,
      isFirstParty: false,
      organizationId: null,
      ownerUserId: null,
    },
    {
      clientId: 'whisperflow-demo',
      name: 'Whisperflow',
      clientType: 'PUBLIC',
      redirectUris: [
        'http://localhost:5173/api/auth/callback',
        'http://localhost:3002/api/auth/callback',
      ],
      allowedScopes: ['openid', 'profile', 'email'],
      isActive: true,
      isFirstParty: false,
      organizationId: null,
      ownerUserId: null,
    },
    {
      clientId: 'vercel-demo',
      name: 'Vercel',
      clientType: 'PUBLIC',
      redirectUris: [
        'http://localhost:5173/api/auth/callback',
        'http://localhost:3002/api/auth/callback',
      ],
      allowedScopes: ['openid', 'profile', 'email'],
      isActive: true,
      isFirstParty: false,
      organizationId: null,
      ownerUserId: null,
    },
    {
      clientId: 'org-a-finance',
      name: 'Org A Finance Portal',
      clientType: 'PUBLIC',
      redirectUris: ['http://localhost:3001/api/auth/callback', 'http://localhost:4101/callback'],
      allowedScopes: ['openid', 'profile', 'email'],
      isActive: true,
      isFirstParty: true,
      organizationId: orgA.id,
      ownerUserId: adminUser.id,
    },
    {
      clientId: 'org-a-hr',
      name: 'Org A HR Portal',
      clientType: 'PUBLIC',
      redirectUris: ['http://localhost:3002/api/auth/callback', 'http://localhost:4102/callback'],
      allowedScopes: ['openid', 'profile', 'email'],
      isActive: true,
      isFirstParty: true,
      organizationId: orgA.id,
      ownerUserId: adminUser.id,
    },
  ];

  const syncedClients = [];
  for (const c of clientsData) {
    const saved = await prisma.oAuthClient.upsert({
      where: { clientId: c.clientId },
      update: {
        name: c.name,
        redirectUris: c.redirectUris,
        allowedScopes: c.allowedScopes,
        isActive: c.isActive,
        isFirstParty: c.isFirstParty,
        organizationId: c.organizationId,
        ownerUserId: c.ownerUserId,
      },
      create: c,
    });
    syncedClients.push(saved);
  }
  console.log(`✔ Synced ${syncedClients.length} OAuth clients in Postgres.`);

  const seedAudit = await prisma.auditLog.create({
    data: {
      id: crypto.randomUUID(),
      actorUserId: adminUser.id,
      action: 'DATABASE_SEEDED',
      resourceType: 'SYSTEM',
      status: 'SUCCESS',
      metadata: {
        adminEmail,
        orgs: [neonOrg.slug, orgA.slug],
        clients: syncedClients.map((c) => c.clientId),
      },
    },
  });

  // 7. Mirror all seeded documents into MongoDB (if MONGODB_URI is configured)
  const mongoUri = (process.env.MONGODB_URI || '').trim();
  if (mongoUri) {
    const mongo = new MongoClient(mongoUri, { serverSelectionTimeoutMS: 5000 });
    try {
      await mongo.connect();
      const db = mongo.db();

      for (const user of [
        adminUser,
        neonAdminUser,
        neonHrmUser,
        neonFinanceUser,
        financeUser,
        hrUser,
      ]) {
        await db.collection('users').updateOne({ id: user.id }, { $set: user }, { upsert: true });
      }
      for (const org of [neonOrg, orgA]) {
        await db.collection('organizations').updateOne({ id: org.id }, { $set: org }, { upsert: true });
      }
      for (const m of syncedMemberships) {
        await db
          .collection('memberships')
          .updateOne(
            { userId: m.userId, organizationId: m.organizationId },
            { $set: m },
            { upsert: true }
          );
      }
      for (const cl of syncedClients) {
        await db
          .collection('oauth_clients')
          .updateOne({ clientId: cl.clientId }, { $set: cl }, { upsert: true });
      }
      await db.collection('audit_logs').insertOne(seedAudit);
      console.log('✔ Seeded documents mirrored to MongoDB successfully.');
    } catch (err) {
      console.warn(
        'Warning: MongoDB mirror skipped during seed:',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      await mongo.close();
    }
  }

  console.log('Seed completed successfully.');
}

seedDatabase()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
