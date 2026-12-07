import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { bootstrap } from './bootstrap';
import type { PeopleManagementMemberLookup } from './modules/people-management/facades/member-lookup-contract';
import { loadConfig } from './shared/config';
import { createLogger } from './shared/logger';

/**
 * TODO(step5): trocar pela `PeopleManagementFacade` real. Até lá nenhum usuário tem membro vinculado,
 * então o JWT sai com `memberId = null` (comportamento já previsto na spec).
 */
const unlinkedMembers: PeopleManagementMemberLookup = { findMemberByUserId: async () => null };

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const logger = createLogger({ level: config.logLevel });
  const pool = new pg.Pool({ connectionString: config.databaseUrl });
  pool.on('error', (error) => logger.error({ err: error }, 'idle database client error'));
  const db = drizzle(pool);

  const { app } = await bootstrap({ config, db, logger, peopleManagement: unlinkedMembers });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'shutting down');
    await app.close();
    await pool.end();
    process.exit(0);
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ port: config.port, host: config.host });
}

main().catch((error: unknown) => {
  // Falhas de configuração/startup: mensagem objetiva e sem valores sensíveis.
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
