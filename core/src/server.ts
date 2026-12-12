import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { bootstrap } from "./bootstrap";
import { loadConfig } from "./shared/config";
import { createLogger } from "./shared/logger";

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const logger = createLogger({ level: config.logLevel });
  const pool = new pg.Pool({ connectionString: config.databaseUrl });
  pool.on("error", (error) =>
    logger.error({ err: error }, "idle database client error"),
  );
  const db = drizzle(pool);

  const { app, fileUploadFacade } = await bootstrap({
    config,
    db,
    logger,
  });

  // Limpeza de reservas de upload vencidas e arquivos liberados (spec 01 §4.8.5).
  const purgeTimer = config.s3
    ? setInterval(() => {
        fileUploadFacade
          .purgeExpiredUploads({ correlationId: "file-upload-purge" })
          .then(({ purged, failed }) => {
            if (purged > 0 || failed > 0) logger.info({ purged, failed }, "file uploads purged");
          })
          .catch((error: unknown) => logger.warn({ err: error }, "file upload purge failed"));
      }, 5 * 60 * 1000)
    : null;
  purgeTimer?.unref();

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, "shutting down");
    if (purgeTimer) clearInterval(purgeTimer);
    await app.close();
    await pool.end();
    process.exit(0);
  };
  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));

  await app.listen({ port: config.port, host: config.host });
}

main().catch((error: unknown) => {
  // Falhas de configuração/startup: mensagem objetiva e sem valores sensíveis.
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
