import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { bootstrap } from './bootstrap';
import type { LessonsTeacherScheduleLookup } from './modules/lessons/facades/teacher-schedule-contract';
import { loadConfig } from './shared/config';
import { createLogger } from './shared/logger';

/**
 * TODO(lessons): trocar pela `LessonsFacade` real (ADR-023). Enquanto o BC Lessons não existe não há
 * aula agendada, então inativar professor nunca é bloqueado por aulas futuras.
 */
const noScheduledLessons: LessonsTeacherScheduleLookup = {
  hasScheduledLessonsForTeacher: async () => ({
    hasBlockingScheduledLessons: false,
    scheduledLessonCount: 0,
    scheduledLessonIds: [],
  }),
};

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const logger = createLogger({ level: config.logLevel });
  const pool = new pg.Pool({ connectionString: config.databaseUrl });
  pool.on('error', (error) => logger.error({ err: error }, 'idle database client error'));
  const db = drizzle(pool);

  const { app } = await bootstrap({ config, db, logger, lessons: noScheduledLessons });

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
