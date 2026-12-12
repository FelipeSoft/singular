import { randomBytes } from 'node:crypto';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import * as academicCatalogSchema from '../modules/academic-catalog/models/repositories/schema';
import * as attendanceTrackingSchema from '../modules/attendance-tracking/models/repositories/schema';
import * as enrollmentsSchema from '../modules/enrollments/models/repositories/schema';
import * as iamSchema from '../modules/identity-access-management/models/repositories/schema';
import * as lessonsSchema from '../modules/lessons/models/repositories/schema';
import * as peopleManagementSchema from '../modules/people-management/models/repositories/schema';
import * as fileUploadSchema from '../shared/storage/schema';

export const schema = {
  ...iamSchema,
  ...lessonsSchema,
  ...peopleManagementSchema,
  ...enrollmentsSchema,
  ...attendanceTrackingSchema,
  ...academicCatalogSchema,
  ...fileUploadSchema,
};

export interface TestDatabase {
  name: string;
  pool: pg.Pool;
  db: NodePgDatabase<typeof schema>;
  reset(): Promise<void>;
  close(): Promise<void>;
  dispose(): Promise<void>;
}

/**
 * Cria um banco PostgreSQL efêmero e isolado por arquivo de teste. Requer
 * `TEST_DATABASE_URL` apontando para um servidor onde o usuário possa executar
 * `CREATE DATABASE`.
 */
export async function createTestDatabase(
  options: { migrate?: boolean } = {},
): Promise<TestDatabase> {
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
  pool.on('error', () => undefined);
  const db = drizzle(pool, { schema });

  if (options.migrate ?? true) {
    await migrate(db, { migrationsFolder: './drizzle' });
  }

  const reset = async () => {
    const { rows } = await pool.query<{ tablename: string }>(
      `SELECT tablename
       FROM pg_tables
       WHERE schemaname = 'public' AND tablename <> '__drizzle_migrations'`,
    );
    if (rows.length === 0) return;
    const tableNames = rows
      .map(({ tablename }) => `"${tablename.replace(/"/g, '""')}"`)
      .join(', ');
    await pool.query(`TRUNCATE TABLE ${tableNames} RESTART IDENTITY CASCADE`);
  };
  const dispose = async () => {
    await pool.end();
    const cleaner = new pg.Client({ connectionString: adminUrl });
    await cleaner.connect();
    try {
      await cleaner.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    } finally {
      await cleaner.end();
    }
  };

  return {
    name,
    pool,
    db,
    reset,
    close: dispose,
    dispose,
  };
}