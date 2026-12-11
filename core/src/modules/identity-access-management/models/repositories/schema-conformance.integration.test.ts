import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createTestDatabase,
  type TestDatabase,
} from "../../../../test-support/test-database";

/**
 * Cruza a migration gerada pelo Drizzle com o DDL de `specs/02-database-schema.md`:
 * o DDL do `02` (somente o contexto IAM) é aplicado em um banco, a migration em outro,
 * e os catálogos do PostgreSQL são comparados. As ÚNICAS diferenças permitidas são
 * os desvios aprovados: constraints nomeadas (A7) e a coluna `details` (A4).
 */

// Caminho da spec: SPEC_SCHEMA_PATH (se definido) > layout do monorepo (core/ ao lado de ../../singular-specs) > ./specs.
const SPEC_CANDIDATES = [
  process.env.SPEC_SCHEMA_PATH,
  resolve(process.cwd(), '../../singular-specs/specs/02-database-schema.md'),
  resolve(process.cwd(), 'specs/02-database-schema.md'),
].filter((candidate): candidate is string => typeof candidate === 'string' && candidate.length > 0);
const SPEC_PATH =
  SPEC_CANDIDATES.find((candidate) => existsSync(candidate)) ??
  SPEC_CANDIDATES[0] ??
  'specs/02-database-schema.md';

const IAM_TABLES = new Set(['users', 'iam_audit_events']);
const IAM_ENUMS = new Set(['user_role', 'user_status']);

const IAM_STATEMENT_PATTERNS = [
  /^CREATE TYPE user_role\b/i,
  /^CREATE TYPE user_status\b/i,
  /^CREATE TABLE users\b/i,
  /^CREATE INDEX idx_users_role_status\b/i,
  /^CREATE TABLE iam_audit_events\b/i,
  /^CREATE INDEX idx_iam_audit_events_user_id\b/i,
];

function extractIamDdl(markdown: string): string[] {
  const block = /```sql\n([\s\S]*?)```/.exec(markdown.replace(/\r/g, ""));
  if (!block?.[1]) throw new Error(`Bloco SQL não encontrado em ${SPEC_PATH}`);
  const statements = block[1]
    .replace(/--.*$/gm, "")
    .split(";")
    .map((s) => s.trim())
    .filter((s) => IAM_STATEMENT_PATTERNS.some((p) => p.test(s)));
  return statements;
}

async function describeSchema(target: TestDatabase) {
  const q = async (sql: string) =>
    (await target.pool.query(sql)).rows as Record<string, unknown>[];

  const columns = await q(`
    SELECT table_name, column_name, udt_name, data_type, is_nullable, column_default,
           character_maximum_length
      FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name IN ('users', 'iam_audit_events')
     ORDER BY table_name, column_name`);

  const constraints = await q(`
    SELECT c.conrelid::regclass::text AS table_name, c.contype, pg_get_constraintdef(c.oid) AS definition
      FROM pg_constraint c
     WHERE c.conrelid IN ('users'::regclass, 'iam_audit_events'::regclass)
     ORDER BY 1, 2, 3`);

  const indexes = await q(`
    SELECT i.tablename AS table_name, i.indexname, i.indexdef
      FROM pg_indexes i
     WHERE i.schemaname = 'public' AND i.tablename IN ('users', 'iam_audit_events')
       AND NOT EXISTS (
         SELECT 1 FROM pg_constraint c WHERE c.conindid = (quote_ident(i.schemaname)||'.'||quote_ident(i.indexname))::regclass
       )
     ORDER BY 1, 2`);

  const enums = await q(`
    SELECT t.typname, array_agg(e.enumlabel::text ORDER BY e.enumsortorder) AS labels
      FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid
     WHERE t.typname IN ('user_role', 'user_status')
     GROUP BY t.typname ORDER BY 1`);

  const constraintRows = await q(`
    SELECT c.conrelid::regclass::text AS table_name, c.conname
      FROM pg_constraint c
     WHERE c.connamespace = 'public'::regnamespace
     ORDER BY 2`);
     
  const constraintNames = await q(`
    SELECT conname FROM pg_constraint WHERE conrelid IN ('users'::regclass, 'iam_audit_events'::regclass) ORDER BY 1`);

  return {
    columns: columns.filter((c) => IAM_TABLES.has(c.table_name as string)),
    constraints: constraints.filter((c) => IAM_TABLES.has(c.table_name as string)),
    indexes: indexes.filter((i) => IAM_TABLES.has(i.table_name as string)),
    enums: enums.filter((e) => IAM_ENUMS.has(e.typname as string)),
    constraintNames: constraintRows
      .filter((r) => IAM_TABLES.has(r.table_name as string))
      .map((r) => r.conname as string),
  };
}

describe("IT-DB-03 — Conformidade do schema Drizzle com specs/02-database-schema.md (derivado)", () => {
  let fromSpec: TestDatabase;
  let fromMigration: TestDatabase;
  let specSchema: Awaited<ReturnType<typeof describeSchema>>;
  let migratedSchema: Awaited<ReturnType<typeof describeSchema>>;

  beforeAll(async () => {
    const ddl = extractIamDdl(readFileSync(SPEC_PATH, "utf8"));
    expect(ddl).toHaveLength(IAM_STATEMENT_PATTERNS.length); // falha se o 02 mudar e a extração ficar incompleta

    fromSpec = await createTestDatabase({ migrate: false });
    fromMigration = await createTestDatabase({ migrate: true });
    for (const statement of ddl) await fromSpec.pool.query(statement);

    specSchema = await describeSchema(fromSpec);
    migratedSchema = await describeSchema(fromMigration);
  });

  afterAll(async () => {
    await fromSpec?.dispose();
    await fromMigration?.dispose();
  });

  it("enums de IAM têm exatamente os mesmos rótulos, na mesma ordem", () => {
    expect(migratedSchema.enums).toEqual(specSchema.enums);
    expect(migratedSchema.enums).toEqual([
      {
        typname: "user_role",
        labels: ["STUDENT", "TEACHER", "COORDINATOR", "ADMINISTRATIVE_STAFF"],
      },
      { typname: "user_status", labels: ["ACTIVE", "INACTIVE"] },
    ]);
  });

  it("colunas (tipo, nulabilidade, default, tamanho) são idênticas, exceto a coluna aprovada `details`", () => {
    expect(migratedSchema.columns).toEqual(specSchema.columns);
  });

  it('coluna aprovada `iam_audit_events.details` é JSONB NOT NULL DEFAULT \'{}\'', () => {
    const details = migratedSchema.columns.find(
      (c) => c.table_name === 'iam_audit_events' && c.column_name === 'details',
    );
    expect(details).toMatchObject({ udt_name: 'jsonb', is_nullable: 'NO' });
  });
  it("coluna aprovada `iam_audit_events.details` é JSONB NOT NULL DEFAULT '{}'", () => {
    const details = migratedSchema.columns.find(
      (c) => c.table_name === "iam_audit_events" && c.column_name === "details",
    );
    expect(details).toMatchObject({ udt_name: "jsonb", is_nullable: "NO" });
    expect(String(details?.column_default)).toContain("'{}'::jsonb");
  });

  it("PK, UNIQUE e FK têm definições idênticas (ignorando apenas os nomes das constraints)", () => {
    expect(migratedSchema.constraints).toEqual(specSchema.constraints);
  });

  it("índices avulsos (nome e definição) são idênticos", () => {
    expect(migratedSchema.indexes).toEqual(specSchema.indexes);
    expect(migratedSchema.indexes.map((i) => i.indexname)).toEqual([
      "idx_iam_audit_events_user_id",
      "idx_users_role_status",
    ]);
  });

  it("constraints UNIQUE e FK têm os nomes explícitos decididos em A7", () => {
    expect(migratedSchema.constraintNames).toEqual(
      expect.arrayContaining([
        "uq_users_email",
        "uq_users_idempotency_key",
        "uq_iam_audit_events_idempotency_key",
        "fk_iam_audit_events_user_id",
      ]),
    );
  });
});