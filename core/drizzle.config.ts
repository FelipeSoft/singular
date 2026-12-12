import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

declare const process: { env: Record<string, string | undefined> };

export default defineConfig({
  dialect: 'postgresql',
  schema: ['./src/modules/*/models/repositories/schema.ts', './src/shared/storage/schema.ts'],
  out: './drizzle',
  // Required only for `db:migrate`; `db:generate` does not connect to the database.
  dbCredentials: { url: process.env['DATABASE_URL'] ?? '' },
});
