import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/modules/*/models/repositories/schema.ts',
  out: './drizzle',
  // Necessário apenas para `db:migrate`; `db:generate` não conecta ao banco.
  dbCredentials: { url: process.env['DATABASE_URL'] ?? '' },
});
