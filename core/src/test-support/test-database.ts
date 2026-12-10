import { randomBytes } from 'node:crypto';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import * as iamSchema from '../modules/identity-access-management/models/repositories/schema';
import * as peopleSchema from '../modules/people-management/models/repositories/schema';

<<<<<<< HEAD
export const schema = { ...iamSchema, ...peopleSchema };
=======
import * as enrollmentsSchema from '../modules/enrollments/models/repositories/schema';

export const schema = { ...iamSchema, ...enrollmentsSchema };
>>>>>>> 6209c5ea817e9173429e5289248717233c88e784

export interface TestDatabase {
  name: string;
  pool: pg.Pool;
  db: NodePgDatabase<typeof schema>;
  dispose(): Promise<void>;
}

/**
 * Cria um banco PostgreSQL efêmero e isolado por arquivo de teste (spec 04 §1.1: PostgreSQL
 * real via banco efêmero de CI/Testcontainers). Requer `TEST_DATABASE_URL` apontando para
 * um servidor onde o usuário possa executar CREATE DATABASE.
 */
export async function createTestDatabase(options: { migrate?: boolean } = {}): Promise<TestDatabase> {
  const adminUrl = process.env.TEST_DATABASE_URL;
  if (!adminUrl) {
    throw new Error(
      'TEST_DATABASE_URL não definida. Exemplo: postgres://postgres@127.0.0.1:5432/postgres ' +
        '(servidor PostgreSQL efêmero onde seja possível executar CREATE DATABASE).',
    );
  }

  const name = `singular_test_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${name}`);
  } finally {
    await admin.end();
  }

  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const pool = new pg.Pool({ connectionString: url.toString(), max: 10 });
  // Clientes ociosos recebem 57P01 quando o banco efêmero é derrubado (DROP ... WITH FORCE); isso é esperado.
  pool.on('error', () => undefined);
  const db = drizzle(pool, { schema });

  if (options.migrate ?? true) {
    await migrate(db, { migrationsFolder: './drizzle' });
  }

  return {
    name,
    pool,
    db,
    async dispose() {
      await pool.end();
      const cleaner = new pg.Client({ connectionString: adminUrl });
      await cleaner.connect();
      try {
        await cleaner.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      } finally {
        await cleaner.end();
      }
    },
  };
}
