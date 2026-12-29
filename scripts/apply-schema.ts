import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { PrismaClient } from '@prisma/client';

dotenv.config({ path: path.resolve(process.cwd(), 'apps/identity-server/.env') });

const dbUrl = (process.env.DIRECT_URL || process.env.DATABASE_URL || '').trim();
const sep = dbUrl.includes('?') ? '&' : '?';
const prisma = new PrismaClient(
  dbUrl ? { datasources: { db: { url: `${dbUrl}${sep}connect_timeout=30&pool_timeout=30` } } } : undefined
);

function splitSqlStatements(sql: string): string[] {
  const withoutComments = sql
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n');

  const statements: string[] = [];
  let current = '';
  let inDollarQuote = false;

  for (let i = 0; i < withoutComments.length; i++) {
    if (withoutComments[i] === '$' && withoutComments[i + 1] === '$') {
      inDollarQuote = !inDollarQuote;
      current += '$$';
      i += 1;
      continue;
    }

    const ch = withoutComments[i];
    if (ch === ';' && !inDollarQuote) {
      const trimmed = current.trim();
      if (trimmed.length > 0) statements.push(trimmed);
      current = '';
      continue;
    }

    current += ch;
  }

  const tail = current.trim();
  if (tail.length > 0) statements.push(tail);
  return statements;
}

async function applyMigrations() {
  const migrationsDir = path.resolve(process.cwd(), 'apps/identity-server/prisma/migrations');
  if (!fs.existsSync(migrationsDir)) {
    console.log('No migrations directory found.');
    return;
  }

  const dirs = fs.readdirSync(migrationsDir).sort();
  for (const dir of dirs) {
    const file = path.join(migrationsDir, dir, 'migration.sql');
    if (!fs.existsSync(file)) continue;

    console.log(`Applying migration: ${dir}`);
    const sql = fs.readFileSync(file, 'utf8');
    const statements = splitSqlStatements(sql);
    for (let i = 0; i < statements.length; i++) {
      const stmt = statements[i];
      const firstLine = stmt.split(/\r?\n/)[0].slice(0, 72);
      process.stdout.write(`  [${i + 1}/${statements.length}] ${firstLine}...`);
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          await prisma.$executeRawUnsafe(stmt);
          break;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          const transient =
            msg.includes('closed the connection') ||
            msg.includes('10054') ||
            msg.includes('ConnectionReset') ||
            msg.includes('timed out');
          if (!transient || attempt === 3) throw err;
          await new Promise((r) => setTimeout(r, 800 * attempt));
        }
      }
      console.log(' ok');
    }
    console.log(`✔ Applied ${statements.length} DDL statements from ${dir}`);
  }
}

applyMigrations()
  .catch((err) => {
    console.error('Migration failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
