import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * Fronteiras do slice IAM verificadas automaticamente (spec 04 §1.2.5):
 *  1. O domínio é puro: só importa o próprio domínio, `argon2` e `uuid`.
 *  2. Application e Facades não conhecem infraestrutura, Drizzle nem `pg`.
 *  3. IAM só alcança People Management pelas suas Facades.
 * O verificador é testado também contra uma árvore sintética com violações plantadas.
 */
interface Violations {
  domain: string[];
  layers: string[];
  people: string[];
  filesChecked: number;
}

function listTs(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? listTs(full) : full.endsWith('.ts') ? [full] : [];
  });
}

function importsOf(file: string): string[] {
  const source = readFileSync(file, 'utf8');
  const found = new Set<string>();
  for (const m of source.matchAll(/(?:import|export)\s[^'";]*?from\s*['"]([^'"]+)['"]/g)) found.add(m[1]!);
  for (const m of source.matchAll(/(?:^|\n)\s*import\s*['"]([^'"]+)['"]/g)) found.add(m[1]!);
  for (const m of source.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)) found.add(m[1]!);
  return [...found];
}

const isTest = (f: string) => /\.test\.ts$/.test(f) || f.endsWith(`${sep}test-helpers.ts`);

function checkBoundaries(src: string): Violations {
  const iam = join(src, 'iam');
  const all = listTs(iam);
  const production = all.filter((f) => !isTest(f));
  const rel = (f: string) => relative(src, f).split(sep).join('/');
  const target = (file: string, spec: string) => resolve(dirname(file), spec);
  const result: Violations = { domain: [], layers: [], people: [], filesChecked: all.length };

  for (const file of production.filter((f) => f.startsWith(join(iam, 'domain') + sep))) {
    for (const spec of importsOf(file)) {
      const ok = spec.startsWith('.') ? target(file, spec).startsWith(join(iam, 'domain')) : spec === 'argon2' || spec === 'uuid';
      if (!ok) result.domain.push(`${rel(file)} -> ${spec}`);
    }
  }

  const layers = [join(iam, 'application') + sep, join(iam, 'facades') + sep];
  for (const file of production.filter((f) => layers.some((l) => f.startsWith(l)))) {
    for (const spec of importsOf(file)) {
      const toInfra = spec.startsWith('.') && target(file, spec).startsWith(join(iam, 'infrastructure'));
      const toDriver = spec === 'pg' || spec.startsWith('drizzle-orm') || spec.startsWith('drizzle-kit');
      if (toInfra || toDriver) result.layers.push(`${rel(file)} -> ${spec}`);
    }
  }

  for (const file of all) {
    for (const spec of importsOf(file)) {
      if (!spec.startsWith('.')) continue;
      const t = target(file, spec);
      if (t.startsWith(join(src, 'people-management')) && !t.startsWith(join(src, 'people-management', 'facades') + sep)) {
        result.people.push(`${rel(file)} -> ${spec}`);
      }
    }
  }
  return result;
}

describe('Fronteiras de módulo do slice IAM — árvore real', () => {
  const real = checkBoundaries(resolve(process.cwd(), 'src'));

  it('encontra arquivos para verificar (guarda contra teste vacuoso)', () => {
    expect(real.filesChecked).toBeGreaterThan(15);
  });
  it('1. src/iam/domain (produção) só importa o próprio domínio, argon2 e uuid', () => {
    expect(real.domain).toEqual([]);
  });
  it('2. application e facades não importam infraestrutura, drizzle-orm nem pg', () => {
    expect(real.layers).toEqual([]);
  });
  it('3. IAM só alcança people-management via people-management/facades', () => {
    expect(real.people).toEqual([]);
  });
});

describe('Fronteiras de módulo — o verificador detecta violações plantadas', () => {
  const root = mkdtempSync(join(tmpdir(), 'boundaries-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const put = (path: string, content: string) => {
    const full = join(root, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  };

  put('iam/domain/bad-domain.ts', "import { drizzle } from 'drizzle-orm';\nimport { x } from '../infrastructure/repo';\nexport const a = 1;\n");
  put('iam/domain/good-domain.ts', "import argon2 from 'argon2';\nimport { v7 } from 'uuid';\nimport { y } from './other';\n");
  put('iam/application/bad-app.ts', "import pg from 'pg';\nimport { r } from '../infrastructure/drizzle/repo';\n");
  put('iam/facades/bad-facade.ts', "export { z } from '../infrastructure/drizzle/schema';\nconst m = import('drizzle-orm/pg-core');\n");
  put('iam/facades/good-facade.ts', "import { w } from '../../people-management/facades/member-lookup-contract';\n");
  put('iam/application/bad-people.ts', "import { m } from '../../people-management/domain/member';\n");
  put('iam/infrastructure/ok-infra.ts', "import { drizzle } from 'drizzle-orm';\n"); // infraestrutura PODE usar drizzle
  put('iam/domain/ignored.test.ts', "import { describe } from 'vitest';\n"); // testes são ignorados nas regras 1 e 2

  const found = checkBoundaries(root);

  it('regra 1: flagra drizzle-orm e infraestrutura dentro do domínio, e aceita argon2/uuid/relativos', () => {
    expect(found.domain.sort()).toEqual([
      'iam/domain/bad-domain.ts -> ../infrastructure/repo',
      'iam/domain/bad-domain.ts -> drizzle-orm',
    ]);
  });
  it('regra 2: flagra pg, infraestrutura (import, export-from e import dinâmico) e drizzle em application/facades', () => {
    expect(found.layers.sort()).toEqual([
      'iam/application/bad-app.ts -> ../infrastructure/drizzle/repo',
      'iam/application/bad-app.ts -> pg',
      'iam/facades/bad-facade.ts -> ../infrastructure/drizzle/schema',
      'iam/facades/bad-facade.ts -> drizzle-orm/pg-core',
    ]);
  });
  it('regra 3: flagra acesso ao domínio de People e aceita people-management/facades', () => {
    expect(found.people).toEqual(['iam/application/bad-people.ts -> ../../people-management/domain/member']);
  });
});
