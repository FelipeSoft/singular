import { v7 as uuidv7 } from 'uuid';

export interface MemberDeps {
  now(): Date;
  generateId(): string;
}

export function resolveMemberDeps(deps: Partial<MemberDeps> = {}): MemberDeps {
  return {
    now: deps.now ?? (() => new Date()),
    generateId: deps.generateId ?? (() => uuidv7()),
  };
}
