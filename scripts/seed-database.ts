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
  console.log(`Target admin email: ${adminEmail}`);

  const passwordHash = await argon2.hash(adminPassword, {
    type: argon2.argon2id,
    memoryCost,
    timeCost,
    parallelism,
  });

  // 1. Seed System Admin User
  const adminUser = await prisma.user.upsert({
    where: { email: adminEmail },
    update: {
      role: 'ADMIN',
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
      passwordHash,
    },
    create: {
      email: adminEmail,
      passwordHash,
      firstName: 'System',
      lastName: 'Administrator',
      role: 'ADMIN',
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
    },
  });
  console.log(`✔ Admin account synced in Postgres: ${adminUser.id}`);

  // 2. Seed Sample Org A Member Users (Finance & HR)
  const memberPasswordHash = await argon2.hash('OrgMember123!', {
    type: argon2.argon2id,
    memoryCost,
    timeCost,
    parallelism,
  });

  const financeUser = await prisma.user.upsert({
    where: { email: 'finance@orga.example.com' },
    update: {
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
      passwordHash: memberPasswordHash,
    },
    create: {
      email: 'finance@orga.example.com',
      passwordHash: memberPasswordHash,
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
      passwordHash: memberPasswordHash,
    },
    create: {
      email: 'hr@orga.example.com',
      passwordHash: memberPasswordHash,
      firstName: 'Liam',
      lastName: 'HR',
      role: 'USER',
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
    },
  });

  // 3. Seed White-Label Organization ("Org A")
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
  console.log(`✔ Organization synced: ${orgA.name} (slug=${orgA.slug})`);

  // 4. Seed Org A Memberships with Department & Allowed Services
  const membershipsData = [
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
  console.log(`✔ Synced ${syncedMemberships.length} Org A memberships (Executive, Finance, HR).`);

  // 5. Seed First-Party Org A Apps + External Type-2 OAuth Clients (GitHub Demo, Vercel Demo)
  const clientsData = [
    {
      clientId: 'identityhub-web',
      name: 'IdentityHub Console',
      clientType: 'PUBLIC',
      redirectUris: [
        'http://localhost:3000/api/auth/callback',
        'http://localhost:3000/sso/callback',
        'http://localhost:3000/login',
      ],
      allowedScopes: ['openid', 'profile', 'email', 'admin'],
      isActive: true,
      isFirstParty: true,
      organizationId: null,
    },
    {
      clientId: 'org-a-finance',
      name: 'Org A Finance Portal',
      clientType: 'PUBLIC',
      redirectUris: ['http://localhost:3001/api/auth/callback', 'http://localhost:3001/callback'],
      allowedScopes: ['openid', 'profile', 'email'],
      isActive: true,
      isFirstParty: true,
      organizationId: orgA.id,
    },
    {
      clientId: 'org-a-hr',
      name: 'Org A HR Portal',
      clientType: 'PUBLIC',
      redirectUris: [
        'http://localhost:3001/api/auth/callback',
        'http://localhost:3002/api/auth/callback',
        'http://localhost:3002/callback',
      ],
      allowedScopes: ['openid', 'profile', 'email'],
      isActive: true,
      isFirstParty: true,
      organizationId: orgA.id,
    },
    {
      clientId: 'github-demo',
      name: 'GitHub Demo',
      clientType: 'PUBLIC',
      redirectUris: ['http://localhost:3001/api/auth/callback', 'http://localhost:4001/callback'],
      allowedScopes: ['openid', 'profile', 'email'],
      isActive: true,
      isFirstParty: false,
      organizationId: null,
    },
    {
      clientId: 'vercel-demo',
      name: 'Vercel Demo',
      clientType: 'PUBLIC',
      redirectUris: ['http://localhost:3001/api/auth/callback', 'http://localhost:4002/callback'],
      allowedScopes: ['openid', 'profile', 'email'],
      isActive: true,
      isFirstParty: false,
      organizationId: null,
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
      },
      create: c,
    });
    syncedClients.push(saved);
  }
  console.log(`✔ Synced ${syncedClients.length} OAuth clients in Postgres.`);

  // Audit log entry in Postgres
  const seedAudit = await prisma.auditLog.create({
    data: {
      id: crypto.randomUUID(),
      actorUserId: adminUser.id,
      action: 'DATABASE_SEEDED',
      resourceType: 'SYSTEM',
      status: 'SUCCESS',
      metadata: { adminEmail, orgSlug: orgA.slug, clients: syncedClients.map((c) => c.clientId) },
    },
  });

  // 6. Mirror all seeded documents into MongoDB (if MONGODB_URI is configured)
  const mongoUri = (process.env.MONGODB_URI || '').trim();
  if (mongoUri) {
    const mongo = new MongoClient(mongoUri, { serverSelectionTimeoutMS: 5000 });
    try {
      await mongo.connect();
      const db = mongo.db();

      for (const user of [adminUser, financeUser, hrUser]) {
        await db.collection('users').updateOne({ id: user.id }, { $set: user }, { upsert: true });
      }
      await db.collection('organizations').updateOne({ id: orgA.id }, { $set: orgA }, { upsert: true });
      for (const m of syncedMemberships) {
        await db
          .collection('memberships')
          .updateOne({ userId: m.userId, organizationId: m.organizationId }, { $set: m }, { upsert: true });
      }
      for (const cl of syncedClients) {
        await db
          .collection('oauth_clients')
          .updateOne({ clientId: cl.clientId }, { $set: cl }, { upsert: true });
      }
      await db.collection('audit_logs').insertOne({
        ...seedAudit,
        metadata: seedAudit.metadata as Record<string, unknown>,
      });

      console.log('✔ Seeded documents mirrored to MongoDB successfully.');
    } finally {
      await mongo.close();
    }
  } else {
    console.log('⚠ MONGODB_URI not set; skipped MongoDB seed mirror.');
  }

  console.log('Seed completed successfully.');
}

seedDatabase()
  .catch((err) => {
    console.error('❌ Seeding failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
