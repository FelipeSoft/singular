import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { configurePasswordHasher } from '../modules/identity-access-management/models/domain/password-hasher';
import { User } from '../modules/identity-access-management/models/domain/user';
import { UserRole } from '../modules/identity-access-management/models/domain/user-role';
import { UserStatus } from '../modules/identity-access-management/models/domain/user-status';
import { DrizzleORMUserRepository } from '../modules/identity-access-management/models/repositories/drizzle-user-repository';
import { UserAuditEventType } from '../modules/identity-access-management/models/repositories/user-repository';
import { loadConfig } from '../shared/config';

/**
 * Cria o primeiro COORDINATOR (bootstrap do sistema: sem ele ninguém consegue criar as demais contas).
 * Uso: SEED_COORDINATOR_EMAIL=... SEED_COORDINATOR_PASSWORD=... npm run seed:coordinator
 * Idempotente: se o e-mail já existir, não faz nada. A senha nunca é impressa.
 */
async function main(): Promise<void> {
  const email = process.env['SEED_COORDINATOR_EMAIL'];
  const password = process.env['SEED_COORDINATOR_PASSWORD'];
  if (!email || !password) throw new Error('SEED_COORDINATOR_EMAIL and SEED_COORDINATOR_PASSWORD are required');

  const config = loadConfig(process.env);
  configurePasswordHasher(config.passwordHasher);
  const pool = new pg.Pool({ connectionString: config.databaseUrl });
  try {
    const repository = new DrizzleORMUserRepository(drizzle(pool));
    if (await repository.findByEmail(email)) {
      console.log('Coordinator account already exists; nothing to do.');
      return;
    }
    const user = await User.create({ email, plainPassword: password, role: UserRole.COORDINATOR });
    const key = randomUUID();
    await repository.create(user, key, {
      eventType: UserAuditEventType.USER_CREATED,
      previousStatus: null,
      newStatus: UserStatus.ACTIVE,
      actorId: user.userId, // autocriação: não há operador anterior
      correlationId: randomUUID(),
      idempotencyKey: key,
      details: { role: user.role, seeded: true },
    });
    console.log(`Coordinator account created: ${user.email} (${user.userId})`);
  } catch (error) {
    console.error(error);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
