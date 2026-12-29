import app from './app.js';
import { env } from './config/env.js';
import { checkDatabaseConnection, prisma } from './config/database.js';
import { checkMongoHealth, closeMongo } from './db/mongo.js';
import { ResilientStore } from './db/resilientStore.js';
import { ClientService } from './services/client.service.js';
import { getJwks, getPrivateKey } from './crypto/keys.js';

const server = app.listen(env.PORT, async () => {
  console.log(`===========================================`);
  console.log(`🚀 Service:     identity-server`);
  console.log(`🌍 Environment: ${env.NODE_ENV}`);
  console.log(`🔌 Port:        ${env.PORT}`);
  console.log(`🔗 Base URL:    ${env.APP_BASE_URL}`);
  console.log(`🖥️ Frontend URL:${env.FRONTEND_URL}`);

  // Pre-warm RSA JWKS keys, DB connections, and durable sync queue
  try {
    getPrivateKey();
    getJwks();
  } catch {
    // Key loading errors surface when signing endpoints are invoked
  }
  const [isPgConnected, mongoHealth] = await Promise.all([
    checkDatabaseConnection(),
    checkMongoHealth(),
    ResilientStore.sync.ensureHydrated(),
  ]);

  console.log(`🗄️ PostgreSQL:  ${isPgConnected ? 'Connected (Supabase)' : 'Unavailable (Failover active)'}`);
  console.log(
    `🍃 MongoDB:     ${
      mongoHealth.healthy
        ? `Connected (${mongoHealth.latencyMs}ms)`
        : mongoHealth.configured
        ? `Unavailable (${mongoHealth.error || 'error'})`
        : 'Not configured'
    }`
  );

  if (isPgConnected || mongoHealth.healthy) {
    try {
      await Promise.allSettled([
        ClientService.ensureDefaultDevelopmentClients(),
        ResilientStore.superAdmins.listAll(),
        ResilientStore.organizations.findBySlug('neon-org'),
      ]);
      console.log('🛡️ OAuth Clients & Read Cache: Warmed cleanly');
    } catch (err) {
      console.error('Failed to initialize OAuth development clients:', err);
    }
  }
  console.log(`===========================================`);
});

const gracefulShutdown = async (signal: string) => {
  console.log(`\nReceived ${signal}. Shutting down identity-server gracefully...`);
  server.close(async () => {
    console.log('HTTP server closed.');
    await Promise.allSettled([prisma.$disconnect(), closeMongo()]);
    console.log('Database clients disconnected.');
    process.exit(0);
  });
};

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
