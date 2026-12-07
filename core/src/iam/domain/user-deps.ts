import { v7 as uuidv7 } from 'uuid';

/** Dependências não-determinísticas injetáveis (relógio e gerador de UUIDv7). */
export interface UserDeps {
  now: () => Date;
  generateId: () => string;
}

export const defaultUserDeps: UserDeps = {
  now: () => new Date(),
  generateId: () => uuidv7(),
};

export function resolveUserDeps(partial: Partial<UserDeps> = {}): UserDeps {
  return { ...defaultUserDeps, ...partial };
}
