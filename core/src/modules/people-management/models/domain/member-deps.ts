import { v7 as uuidv7 } from 'uuid';

/** Dependências não-determinísticas injetáveis (relógio e gerador de UUIDv7). */
export interface MemberDeps {
  now: () => Date;
  generateId: () => string;
}

export function resolveMemberDeps(partial: Partial<MemberDeps> = {}): MemberDeps {
  return { now: () => new Date(), generateId: () => uuidv7(), ...partial };
}
