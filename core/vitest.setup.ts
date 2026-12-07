import { beforeEach } from 'vitest';
import { configurePasswordHasher } from './src/iam/domain/password-hasher';

// Custo baixo nos testes unitários para manter a suíte rápida.
// O teste de parâmetros padrão (UT-IAM-01) reseta explicitamente para os defaults.
beforeEach(() => {
  configurePasswordHasher({ memoryCostKiB: 1024, timeCost: 1, parallelism: 1 });
});
