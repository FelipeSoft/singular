import { defineConfig } from 'drizzle-kit'

const databaseUrl = (globalThis as typeof globalThis & {
  process?: { env?: Record<string, string | undefined> }
}).process?.env?.DATABASE_URL

export default defineConfig({
  schema: './src/shared/database/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url: databaseUrl ?? 'postgresql://singular:singular@localhost:5432/singular',
  },
})