import { beforeEach } from 'vitest';
import { configurePasswordHasher } from './src/modules/identity-access-management/models/domain/password-hasher';
import 'dotenv/config';
import { config } from 'dotenv';
import { resolve } from 'node:path';

config({ path: resolve(process.cwd(), '.env') });

// Custo baixo nos testes unitários para manter a suíte rápida.
// O teste de parâmetros padrão (UT-IAM-01) reseta explicitamente para os defaults.
beforeEach(() => {
  configurePasswordHasher({ memoryCostKiB: 1024, timeCost: 1, parallelism: 1 });
});
