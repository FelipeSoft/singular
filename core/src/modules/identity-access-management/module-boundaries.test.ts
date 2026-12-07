import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * Fitness test das fronteiras arquiteturais (AGENTS.md §2/§4 e spec 04 §1.2.5), válido para TODOS os
 * módulos em `src/modules/*`:
 *  R1. `models/domain` é puro: só importa o próprio domínio, `argon2` e `uuid`.
 *  R2. `models/services`, `facades`, `controllers` e `views` não conhecem a implementação de persistência
 *      (`drizzle-*`, `schema`, `pg-*` em `models/repositories`) nem `drizzle-orm`/`pg`.
 *  R3. `controllers` e `views` não importam `models/repositories` (nem a interface).
 *  R4. Um módulo só alcança outro módulo por `modules/<outro>/facades/`.
 *  R5. `shared/` não importa `modules/`.
 *  R6. Estrutura de pastas oficial (ADR-021): só os 7 Bounded Contexts da spec em `src/modules/`, cada um
 *      apenas com `controllers/`, `views/`, `facades/` e `models/{domain,services,repositories}/`; em `src/`,
 *      só as entradas listadas em `ALLOWED_SRC_ENTRIES`; em `src/shared/`, só as subpastas listadas.
 *      Para mudar a estrutura, altere primeiro o ADR-021 e o AGENTS.md no `singular-specs`, depois estas listas.
 * O verificador é testado também contra uma árvore sintética com violações plantadas.
 */
interface Report {
  domain: string[];
  persistence: string[];
  controllersViews: string[];
  crossModule: string[];
  shared: string[];
  filesChecked: number;
  crossModuleEdges: number;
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

/** ADR-021: estrutura oficial. Alterar somente junto com o ADR-021 e o AGENTS.md. */
const ALLOWED_MODULES = [
  'academic-catalog',
  'attendance-tracking',
  'enrollments',
  'identity-access-management',
  'lessons',
  'people-management',
  'reports',
];
const ALLOWED_MODULE_DIRS = ['controllers', 'views', 'facades', 'models/domain', 'models/services', 'models/repositories'];
const ALLOWED_SRC_ENTRIES = ['app.ts', 'bootstrap.ts', 'server.ts', 'modules', 'shared', 'scripts', 'test-support'];
const ALLOWED_SHARED_DIRS = ['http', 'storage']; // storage: ObjectStorageFacade (ADR-024)

/** R6: devolve cada arquivo ou pasta fora da estrutura oficial. */
function checkLayout(src: string): string[] {
  const violations: string[] = [];
  const rel = (f: string) => relative(src, f).split(sep).join('/');
  for (const entry of readdirSync(src)) {
    if (!ALLOWED_SRC_ENTRIES.includes(entry)) violations.push(`src/${entry} (entrada não prevista em src/)`);
  }
  const sharedDir = join(src, 'shared');
  if (readdirSync(src).includes('shared')) {
    for (const entry of readdirSync(sharedDir)) {
      if (statSync(join(sharedDir, entry)).isDirectory() && !ALLOWED_SHARED_DIRS.includes(entry)) {
        violations.push(`shared/${entry}/ (subpasta não prevista em shared/)`);
      }
    }
  }
  const modulesDir = join(src, 'modules');
  if (!readdirSync(src).includes('modules')) return violations;
  for (const name of readdirSync(modulesDir)) {
    const moduleDir = join(modulesDir, name);
    if (!statSync(moduleDir).isDirectory()) {
      violations.push(`modules/${name} (arquivo solto em modules/)`);
      continue;
    }
    if (!ALLOWED_MODULES.includes(name)) violations.push(`modules/${name}/ (Bounded Context inexistente na spec)`);
    for (const file of listTs(moduleDir)) {
      const path = relative(moduleDir, file).split(sep).join('/');
      const atRoot = !path.includes('/');
      const allowed = atRoot ? isTestFile(file) : ALLOWED_MODULE_DIRS.some((d) => path.startsWith(`${d}/`));
      if (!allowed) violations.push(`${rel(file)} (fora de ${ALLOWED_MODULE_DIRS.join(', ')})`);
    }
  }
  return violations.sort();
}

const isTestFile = (f: string) => /\.test\.ts$/.test(f) || basename(f) === 'test-helpers.ts';
const isDriver = (spec: string) => spec === 'pg' || spec.startsWith('drizzle-orm') || spec.startsWith('drizzle-kit');
const isPersistenceImpl = (target: string) => /[\\/]models[\\/]repositories[\\/](drizzle-|schema|pg-)/.test(target);

function checkBoundaries(src: string, selfTestFile?: string): Report {
  const modulesDir = join(src, 'modules');
  const report: Report = {
    domain: [], persistence: [], controllersViews: [], crossModule: [], shared: [], filesChecked: 0, crossModuleEdges: 0,
  };
  const rel = (f: string) => relative(src, f).split(sep).join('/');
  const target = (file: string, spec: string) => resolve(dirname(file), spec);
  const inside = (path: string, dir: string) => path === dir || path.startsWith(dir + sep);

  const moduleNames = readdirSync(modulesDir).filter((n) => statSync(join(modulesDir, n)).isDirectory());
  for (const name of moduleNames) {
    const moduleDir = join(modulesDir, name);
    const files = listTs(moduleDir).filter((f) => f !== selfTestFile);
    report.filesChecked += files.length;

    for (const file of files) {
      const imports = importsOf(file);
      const production = !isTestFile(file);
      const inDomain = inside(file, join(moduleDir, 'models', 'domain'));
      const inUpperLayer = ['models/services', 'facades', 'controllers', 'views'].some((d) =>
        inside(file, join(moduleDir, ...d.split('/'))),
      );
      const inControllersViews = ['controllers', 'views'].some((d) => inside(file, join(moduleDir, d)));

      for (const spec of imports) {
        const isRelative = spec.startsWith('.');
        const resolved = isRelative ? target(file, spec) : null;

        if (production && inDomain) {
          const ok = isRelative ? inside(resolved!, join(moduleDir, 'models', 'domain')) : spec === 'argon2' || spec === 'uuid';
          if (!ok) report.domain.push(`${rel(file)} -> ${spec}`);
        }
        if (production && inUpperLayer && (isDriver(spec) || (resolved && isPersistenceImpl(resolved)))) {
          report.persistence.push(`${rel(file)} -> ${spec}`);
        }
        if (production && inControllersViews && resolved && inside(resolved, join(moduleDir, 'models', 'repositories'))) {
          report.controllersViews.push(`${rel(file)} -> ${spec}`);
        }
        if (resolved) {
          const other = moduleNames.find((n) => n !== name && inside(resolved, join(modulesDir, n)));
          if (other) {
            report.crossModuleEdges++;
            if (!inside(resolved, join(modulesDir, other, 'facades'))) report.crossModule.push(`${rel(file)} -> ${spec}`);
          }
        }
      }
    }
  }

  const sharedDir = join(src, 'shared');
  for (const file of readdirSync(src).includes('shared') ? listTs(sharedDir) : []) {
    for (const spec of importsOf(file)) {
      if (spec.startsWith('.') && inside(target(file, spec), modulesDir)) report.shared.push(`${rel(file)} -> ${spec}`);
    }
  }
  return report;
}

describe('Fronteiras arquiteturais — árvore real', () => {
  const real = checkBoundaries(resolve(process.cwd(), 'src'), fileURLToPath(import.meta.url));

  it('verifica uma quantidade realista de arquivos (guarda contra teste vacuoso)', () => {
    expect(real.filesChecked).toBeGreaterThan(20);
  });
  it('R1. models/domain só importa o próprio domínio, argon2 e uuid', () => expect(real.domain).toEqual([]));
  it('R2. services/facades/controllers/views não conhecem drizzle, pg nem a implementação de persistência', () =>
    expect(real.persistence).toEqual([]));
  it('R3. controllers e views não importam models/repositories', () => expect(real.controllersViews).toEqual([]));
  it('R4. módulos só se alcançam por modules/<bc>/facades/', () => expect(real.crossModule).toEqual([]));
  it('R5. shared/ não importa modules/', () => expect(real.shared).toEqual([]));
  it('R6. estrutura de pastas oficial (ADR-021)', () => expect(checkLayout(resolve(process.cwd(), 'src'))).toEqual([]));
});

describe('Estrutura de pastas (R6) — o verificador detecta violações plantadas', () => {
  const root = mkdtempSync(join(tmpdir(), 'layout-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const put = (path: string) => {
    const full = join(root, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, 'export {};\n');
  };
  put('app.ts');
  put('utils/helpers.ts');
  put('shared/http/problem.ts');
  put('shared/helpers/format.ts');
  put('modules/enrollments/models/domain/enrollment.ts');
  put('modules/enrollments/controllers/enrollments.controller.ts');
  put('modules/enrollments/module.test.ts');
  put('modules/enrollments/domain/enrollment.ts');
  put('modules/enrollments/index.ts');
  put('modules/enrollments/models/entities/enrollment.ts');
  put('modules/billing/controllers/billing.controller.ts');

  it('aceita a estrutura oficial e flagra pastas e módulos inventados', () => {
    expect(checkLayout(root)).toEqual([
      'modules/billing/ (Bounded Context inexistente na spec)',
      'modules/enrollments/domain/enrollment.ts (fora de controllers, views, facades, models/domain, models/services, models/repositories)',
      'modules/enrollments/index.ts (fora de controllers, views, facades, models/domain, models/services, models/repositories)',
      'modules/enrollments/models/entities/enrollment.ts (fora de controllers, views, facades, models/domain, models/services, models/repositories)',
      'shared/helpers/ (subpasta não prevista em shared/)',
      'src/utils (entrada não prevista em src/)',
    ]);
  });
});

describe('Fronteiras arquiteturais — o verificador detecta violações plantadas', () => {
  const root = mkdtempSync(join(tmpdir(), 'boundaries-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const put = (path: string, content: string) => {
    const full = join(root, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  };

  // alpha: módulo com violações; beta: módulo alvo
  put('modules/alpha/models/domain/bad.ts', "import { drizzle } from 'drizzle-orm';\nimport { r } from '../repositories/user-repository';\n");
  put('modules/alpha/models/domain/good.ts', "import argon2 from 'argon2';\nimport { v7 } from 'uuid';\nimport { y } from './other';\n");
  put('modules/alpha/models/domain/ignored.test.ts', "import { x } from 'vitest';\n");
  put('modules/alpha/models/services/bad.ts', "import pg from 'pg';\nimport { r } from '../repositories/drizzle-user-repository';\nimport { s } from '../repositories/schema';\n");
  put('modules/alpha/models/services/good.ts', "import { r } from '../repositories/user-repository';\n");
  put('modules/alpha/facades/bad.ts', "export { z } from '../models/repositories/pg-errors';\nconst m = import('drizzle-orm/pg-core');\n");
  put('modules/alpha/controllers/bad.ts', "import { r } from '../models/repositories/user-repository';\n");
  put('modules/alpha/views/bad.ts', "import { r } from '../models/repositories/user-repository';\n");
  put('modules/alpha/controllers/good.ts', "import { s } from '../models/services/good';\nimport { f } from '../../beta/facades/api';\n");
  put('modules/alpha/models/repositories/user-repository.ts', 'export interface R {}\n');
  put('modules/alpha/models/repositories/drizzle-user-repository.ts', "import { drizzle } from 'drizzle-orm';\n"); // infraestrutura PODE usar drizzle
  put('modules/alpha/models/services/cross.ts', "import { m } from '../../../beta/models/domain/member';\n");
  put('modules/beta/facades/api.ts', 'export const a = 1;\n');
  put('modules/beta/models/domain/member.ts', 'export const m = 1;\n');
  put('shared/bad.ts', "import { x } from '../modules/alpha/facades/bad';\n");
  put('shared/good.ts', "import { y } from './other';\n");

  const found = checkBoundaries(root);

  it('R1: flagra drizzle-orm e repositories no domínio, e aceita argon2/uuid/relativos do domínio', () => {
    expect(found.domain.sort()).toEqual([
      'modules/alpha/models/domain/bad.ts -> ../repositories/user-repository',
      'modules/alpha/models/domain/bad.ts -> drizzle-orm',
    ]);
  });
  it('R2: flagra pg, drizzle (import, export-from e import dinâmico) e implementação de persistência; aceita a interface', () => {
    expect(found.persistence.sort()).toEqual([
      'modules/alpha/facades/bad.ts -> ../models/repositories/pg-errors',
      'modules/alpha/facades/bad.ts -> drizzle-orm/pg-core',
      'modules/alpha/models/services/bad.ts -> ../repositories/drizzle-user-repository',
      'modules/alpha/models/services/bad.ts -> ../repositories/schema',
      'modules/alpha/models/services/bad.ts -> pg',
    ]);
  });
  it('R3: flagra controllers e views importando repositories, mesmo a interface', () => {
    expect(found.controllersViews.sort()).toEqual([
      'modules/alpha/controllers/bad.ts -> ../models/repositories/user-repository',
      'modules/alpha/views/bad.ts -> ../models/repositories/user-repository',
    ]);
  });
  it('R4: flagra acesso ao interior de outro módulo e aceita facades/', () => {
    expect(found.crossModule).toEqual(['modules/alpha/models/services/cross.ts -> ../../../beta/models/domain/member']);
    expect(found.crossModuleEdges).toBe(2);
  });
  it('R5: flagra shared importando modules', () => {
    expect(found.shared).toEqual(['shared/bad.ts -> ../modules/alpha/facades/bad']);
  });
});
