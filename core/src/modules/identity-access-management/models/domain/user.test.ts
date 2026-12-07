import { describe, expect, it } from 'vitest';
import { User } from './user';
import { UserRole } from './user-role';
import { UserStatus } from './user-status';
import { IamDomainError } from './iam-domain-error';
import {
  configurePasswordHasher,
  DEFAULT_PASSWORD_HASHER_OPTIONS,
} from './password-hasher';
import {
  UUID_V7_REGEX,
  VALID_EMAIL,
  VALID_PASSWORD,
  defaultInput,
  makeClock,
} from './test-helpers';

async function expectValidationError(
  promise: Promise<unknown>,
  field: string,
): Promise<IamDomainError> {
  const error = await promise.then(
    () => {
      throw new Error('Esperava rejeição, mas a operação foi concluída');
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(IamDomainError);
  const domainError = error as IamDomainError;
  expect(domainError.code).toBe('VALIDATION_ERROR');
  expect(domainError.statusCode).toBe(400);
  expect(domainError.validation.map((v) => v.field)).toContain(field);
  return domainError;
}

// ---------------------------------------------------------------------------
describe('UT-IAM-01 — Criação e hash de senha (User.create)', () => {
  it('cria usuário ACTIVE com UUIDv7, e-mail normalizado e datas iguais', async () => {
    const clock = makeClock();
    const user = await User.create(defaultInput({ email: '  Secretaria@Sanquim.EDU.br ' }), clock.deps());

    expect(user.status).toBe(UserStatus.ACTIVE);
    expect(user.userId).toMatch(UUID_V7_REGEX);
    expect(user.email).toBe('secretaria@sanquim.edu.br');
    expect(user.role).toBe(UserRole.ADMINISTRATIVE_STAFF);
    expect(user.createdAt).toEqual(new Date('2026-12-06T12:00:00.000Z'));
    expect(user.updatedAt).toEqual(user.createdAt);
  });

  it('gera passwordHash Argon2id e nunca armazena a senha em texto plano', async () => {
    const user = await User.create(defaultInput());
    const snapshot = user.toSnapshot();

    expect(snapshot.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(snapshot.passwordHash).not.toContain(VALID_PASSWORD);
    expect(JSON.stringify(snapshot)).not.toContain(VALID_PASSWORD);
  });

  it('gera hashes diferentes para a mesma senha (salt aleatório)', async () => {
    const a = await User.create(defaultInput());
    const b = await User.create(defaultInput());
    expect(a.toSnapshot().passwordHash).not.toBe(b.toSnapshot().passwordHash);
  });

  it('usa por padrão os parâmetros Argon2id definidos (19 MiB, t=2, p=1)', async () => {
    configurePasswordHasher({ ...DEFAULT_PASSWORD_HASHER_OPTIONS });
    const user = await User.create(defaultInput());
    expect(user.toSnapshot().passwordHash).toContain('$m=19456,t=2,p=1$');
  });

  it('gera UUIDv7 distintos para usuários distintos', async () => {
    const a = await User.create(defaultInput({ email: 'a@sanquim.edu.br' }));
    const b = await User.create(defaultInput({ email: 'b@sanquim.edu.br' }));
    expect(a.userId).not.toBe(b.userId);
  });

  it.each([
    ['7 caracteres (limite - 1)', 'Abc1234'],
    ['vazia', ''],
    ['apenas letras (sem número/símbolo)', 'abcdefghij'],
    ['apenas números (sem letra)', '1234567890'],
    ['apenas símbolos (sem letra)', '!@#$%^&*()'],
    ['129 caracteres (limite + 1)', 'a1'.repeat(64) + 'b'],
  ])('rejeita senha inválida: %s', async (_label, password) => {
    await expectValidationError(User.create(defaultInput({ plainPassword: password })), 'plainPassword');
  });

  it.each([
    ['8 caracteres (limite exato)', 'Abc12345'],
    ['128 caracteres (limite exato)', 'a1'.repeat(64)],
    ['letra + símbolo', 'SenhaForte!'],
    ['com acentos e espaço', 'Coração forte 2026'],
  ])('aceita senha válida: %s', async (_label, password) => {
    const user = await User.create(defaultInput({ plainPassword: password }));
    expect(await user.verifyPassword(password)).toBe(true);
  });

  it.each([
    ['sem arroba', 'secretaria.sanquim.edu.br'],
    ['sem domínio', 'secretaria@'],
    ['sem parte local', '@sanquim.edu.br'],
    ['sem ponto no domínio', 'secretaria@sanquim'],
    ['com espaço interno', 'sec retaria@sanquim.edu.br'],
    ['vazio', ''],
    ['só espaços', '   '],
    ['maior que 255 caracteres', `${'a'.repeat(250)}@x.com`],
  ])('rejeita e-mail inválido: %s', async (_label, email) => {
    await expectValidationError(User.create(defaultInput({ email })), 'email');
  });

  it('rejeita role fora do enum UserRole', async () => {
    await expectValidationError(
      User.create({ ...defaultInput(), role: 'ADMIN' as unknown as UserRole }),
      'role',
    );
  });

  it('reporta todas as violações de uma vez e não vaza a senha na mensagem de erro', async () => {
    const error = await expectValidationError(
      User.create({ email: 'invalido', plainPassword: 'curta', role: 'X' as unknown as UserRole }),
      'email',
    );
    expect(error.validation.map((v) => v.field).sort()).toEqual(['email', 'plainPassword', 'role']);
    expect(JSON.stringify(error.validation)).not.toContain('curta');
    expect(error.message).not.toContain('curta');
  });
});

// ---------------------------------------------------------------------------
describe('UT-IAM-02 — Verificação de senha (verifyPassword)', () => {
  it('retorna true para a senha correta', async () => {
    const user = await User.create(defaultInput());
    expect(await user.verifyPassword(VALID_PASSWORD)).toBe(true);
  });

  it('retorna false para senha incorreta', async () => {
    const user = await User.create(defaultInput());
    expect(await user.verifyPassword('SenhaErrada@2026')).toBe(false);
  });

  it('é sensível a maiúsculas/minúsculas e a espaços', async () => {
    const user = await User.create(defaultInput());
    expect(await user.verifyPassword(VALID_PASSWORD.toLowerCase())).toBe(false);
    expect(await user.verifyPassword(` ${VALID_PASSWORD}`)).toBe(false);
    expect(await user.verifyPassword(`${VALID_PASSWORD} `)).toBe(false);
  });

  it('retorna false para senha vazia, sem lançar erro', async () => {
    const user = await User.create(defaultInput());
    expect(await user.verifyPassword('')).toBe(false);
  });

  it('retorna false (sem lançar) quando o valor recebido não é string', async () => {
    const user = await User.create(defaultInput());
    expect(await user.verifyPassword(undefined as unknown as string)).toBe(false);
    expect(await user.verifyPassword(null as unknown as string)).toBe(false);
  });

  it('retorna false (sem lançar) quando o hash armazenado está corrompido', async () => {
    const user = await User.create(defaultInput());
    const corrupted = User.with({ ...user.toSnapshot(), passwordHash: 'nao-e-um-hash' });
    expect(await corrupted.verifyPassword(VALID_PASSWORD)).toBe(false);
  });

  it('não decide sobre status: usuário INACTIVE com senha correta ainda verifica true', async () => {
    const user = await User.create(defaultInput());
    user.inactivate();
    expect(await user.verifyPassword(VALID_PASSWORD)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
describe('UT-IAM-03 — Atualização de credenciais (updateAuthenticationPair)', () => {
  it('atualiza apenas o e-mail, preservando o hash', async () => {
    const clock = makeClock();
    const user = await User.create(defaultInput(), clock.deps());
    const hashBefore = user.toSnapshot().passwordHash;
    clock.advance(1000);

    await user.updateAuthenticationPair('Novo.Email@sanquim.edu.br', null);

    expect(user.email).toBe('novo.email@sanquim.edu.br');
    expect(user.toSnapshot().passwordHash).toBe(hashBefore);
    expect(user.updatedAt).toEqual(new Date('2026-12-06T12:00:01.000Z'));
    expect(user.createdAt).toEqual(new Date('2026-12-06T12:00:00.000Z'));
  });

  it('atualiza apenas a senha: novo hash Argon2id, senha antiga deixa de valer', async () => {
    const clock = makeClock();
    const user = await User.create(defaultInput(), clock.deps());
    const hashBefore = user.toSnapshot().passwordHash;
    clock.advance(1000);

    await user.updateAuthenticationPair(null, 'NovaSenhaSegura#2026');

    expect(user.email).toBe(VALID_EMAIL);
    expect(user.toSnapshot().passwordHash).not.toBe(hashBefore);
    expect(user.toSnapshot().passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(await user.verifyPassword(VALID_PASSWORD)).toBe(false);
    expect(await user.verifyPassword('NovaSenhaSegura#2026')).toBe(true);
    expect(user.updatedAt).toEqual(new Date('2026-12-06T12:00:01.000Z'));
  });

  it('atualiza e-mail e senha juntos', async () => {
    const user = await User.create(defaultInput());
    await user.updateAuthenticationPair('outro@sanquim.edu.br', 'NovaSenhaSegura#2026');
    expect(user.email).toBe('outro@sanquim.edu.br');
    expect(await user.verifyPassword('NovaSenhaSegura#2026')).toBe(true);
  });

  it.each([
    ['ambos null', null, null],
    ['ambos strings vazias', '', ''],
    ['e-mail só espaços e senha null', '   ', null],
    ['e-mail null e senha vazia', null, ''],
  ])('rejeita chamada sem nada a atualizar: %s', async (_label, email, password) => {
    const clock = makeClock();
    const user = await User.create(defaultInput(), clock.deps());
    const before = user.toSnapshot();
    clock.advance(1000);

    await expectValidationError(user.updateAuthenticationPair(email, password), 'body');

    expect(user.toSnapshot()).toEqual(before);
  });

  it('e-mail válido + senha inválida: rejeita e NÃO aplica nem o e-mail (atomicidade)', async () => {
    const clock = makeClock();
    const user = await User.create(defaultInput(), clock.deps());
    const before = user.toSnapshot();
    clock.advance(1000);

    await expectValidationError(user.updateAuthenticationPair('novo@sanquim.edu.br', 'curta1'), 'newPassword');

    expect(user.toSnapshot()).toEqual(before);
  });

  it('e-mail inválido + senha válida: rejeita e NÃO aplica a senha (atomicidade)', async () => {
    const clock = makeClock();
    const user = await User.create(defaultInput(), clock.deps());
    const before = user.toSnapshot();
    clock.advance(1000);

    await expectValidationError(user.updateAuthenticationPair('invalido', 'NovaSenhaSegura#2026'), 'email');

    expect(user.toSnapshot()).toEqual(before);
  });

  it('usa a mensagem do contrato para senha curta e a de complexidade para as demais falhas', async () => {
    const user = await User.create(defaultInput());
    const tooShort = await expectValidationError(user.updateAuthenticationPair(null, 'Ab1'), 'newPassword');
    expect(tooShort.validation[0]?.message).toBe('New password must be at least 8 characters long');

    const notComplex = await expectValidationError(user.updateAuthenticationPair(null, 'somenteletras'), 'newPassword');
    expect(notComplex.validation[0]?.message).toBe('Password does not meet complexity requirements');
  });

  it('mesmo e-mail (após normalização) sem senha é no-op: nada muda, inclusive updatedAt', async () => {
    const clock = makeClock();
    const user = await User.create(defaultInput(), clock.deps());
    const before = user.toSnapshot();
    clock.advance(1000);

    await user.updateAuthenticationPair(`  ${VALID_EMAIL.toUpperCase()} `, null);

    expect(user.toSnapshot()).toEqual(before);
  });

  it('usuário INACTIVE não pode ter credenciais alteradas (409 IAM_USER_INACTIVE) e nada muda', async () => {
    const clock = makeClock();
    const user = await User.create(defaultInput(), clock.deps());
    user.inactivate();
    const before = user.toSnapshot();
    clock.advance(1000);

    const error = await user.updateAuthenticationPair('novo@sanquim.edu.br', 'NovaSenhaSegura#2026').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(IamDomainError);
    expect((error as IamDomainError).code).toBe('IAM_USER_INACTIVE');
    expect((error as IamDomainError).statusCode).toBe(409);
    expect(user.toSnapshot()).toEqual(before);
  });
});

// ---------------------------------------------------------------------------
describe('UT-IAM-04 — Inativação (inactivate) — derivado', () => {
  it('ACTIVE → INACTIVE renova updatedAt e preserva o restante', async () => {
    const clock = makeClock();
    const user = await User.create(defaultInput(), clock.deps());
    const before = user.toSnapshot();
    clock.advance(5000);

    user.inactivate();

    expect(user.status).toBe(UserStatus.INACTIVE);
    expect(user.updatedAt).toEqual(new Date('2026-12-06T12:00:05.000Z'));
    expect({ ...user.toSnapshot(), status: before.status, updatedAt: before.updatedAt }).toEqual(before);
  });

  it('inativar usuário já INACTIVE lança 409 IAM_INVALID_STATUS_TRANSITION sem mutar o estado', async () => {
    const clock = makeClock();
    const user = await User.create(defaultInput(), clock.deps());
    clock.advance(1000);
    user.inactivate();
    const before = user.toSnapshot();
    clock.advance(1000);

    expect(() => user.inactivate()).toThrowError(IamDomainError);
    try {
      user.inactivate();
    } catch (e) {
      expect((e as IamDomainError).code).toBe('IAM_INVALID_STATUS_TRANSITION');
      expect((e as IamDomainError).statusCode).toBe(409);
    }
    expect(user.toSnapshot()).toEqual(before);
  });
});

describe('UT-IAM-05 — Reativação (activate) — derivado', () => {
  it('INACTIVE → ACTIVE renova updatedAt', async () => {
    const clock = makeClock();
    const user = await User.create(defaultInput(), clock.deps());
    user.inactivate();
    clock.advance(7000);

    user.activate();

    expect(user.status).toBe(UserStatus.ACTIVE);
    expect(user.updatedAt).toEqual(new Date('2026-12-06T12:00:07.000Z'));
  });

  it('ativar usuário já ACTIVE lança 409 IAM_INVALID_STATUS_TRANSITION sem mutar o estado', async () => {
    const clock = makeClock();
    const user = await User.create(defaultInput(), clock.deps());
    const before = user.toSnapshot();
    clock.advance(1000);

    let caught: unknown;
    try {
      user.activate();
    } catch (e) {
      caught = e;
    }

    expect((caught as IamDomainError).code).toBe('IAM_INVALID_STATUS_TRANSITION');
    expect((caught as IamDomainError).statusCode).toBe(409);
    expect(user.toSnapshot()).toEqual(before);
  });

  it('ciclo completo ACTIVE → INACTIVE → ACTIVE preserva credenciais', async () => {
    const user = await User.create(defaultInput());
    user.inactivate();
    user.activate();
    expect(await user.verifyPassword(VALID_PASSWORD)).toBe(true);
    expect(user.email).toBe(VALID_EMAIL);
  });
});

// ---------------------------------------------------------------------------
describe('UT-IAM-06 — Reidratação (with) e snapshot (toSnapshot) — derivado', () => {
  it('round-trip: with(toSnapshot()) preserva todos os campos', async () => {
    const original = await User.create(defaultInput({ role: UserRole.COORDINATOR }));
    const rehydrated = User.with(original.toSnapshot());
    expect(rehydrated.toSnapshot()).toEqual(original.toSnapshot());
  });

  it('with() não recalcula nem revalida o hash e preserva updatedAt', () => {
    const props = {
      userId: '0195a1b2-c3d4-7000-8000-000000000800',
      email: 'legado@sanquim.edu.br',
      passwordHash: 'hash-qualquer-vindo-do-banco',
      role: UserRole.TEACHER,
      status: UserStatus.INACTIVE,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-02-01T00:00:00.000Z'),
    };
    const user = User.with(props);
    expect(user.toSnapshot()).toEqual(props);
  });

  it('with() copia os props: mutar o objeto de entrada depois não afeta o agregado', async () => {
    const snapshot = (await User.create(defaultInput())).toSnapshot();
    const user = User.with(snapshot);
    snapshot.email = 'mutado@x.com';
    snapshot.createdAt.setFullYear(1999);
    expect(user.email).toBe(VALID_EMAIL);
    expect(user.createdAt.getFullYear()).toBe(2026);
  });

  it('toSnapshot() devolve cópia: mutar o snapshot não afeta o agregado', async () => {
    const user = await User.create(defaultInput());
    const snapshot = user.toSnapshot();
    snapshot.email = 'mutado@x.com';
    snapshot.status = UserStatus.INACTIVE;
    snapshot.updatedAt.setFullYear(1999);
    expect(user.email).toBe(VALID_EMAIL);
    expect(user.status).toBe(UserStatus.ACTIVE);
    expect(user.updatedAt.getFullYear()).toBe(2026);
  });

  it('getters Date devolvem cópias', async () => {
    const user = await User.create(defaultInput());
    user.createdAt.setFullYear(1999);
    expect(user.createdAt.getFullYear()).toBe(2026);
  });

  it('with() reidratado continua operando normalmente (inativar/verificar senha)', async () => {
    const original = await User.create(defaultInput());
    const user = User.with(original.toSnapshot());
    user.inactivate();
    expect(user.status).toBe(UserStatus.INACTIVE);
    expect(await user.verifyPassword(VALID_PASSWORD)).toBe(true);
  });
});
