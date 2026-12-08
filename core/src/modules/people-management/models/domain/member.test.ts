import { describe, expect, it } from 'vitest';
import { isValidCnpj, isValidCpf } from './documents';
import { Member } from './member';
import type { CreateMemberInput } from './member-props';
import { MemberStatus } from './member-status';
import { MemberAccessPolicy } from './member-access-policy';
import { PeopleManagementDomainError } from './people-management-domain-error';

export const VALID_CPF = '52998224725';
export const VALID_CNPJ = '11222333000181';

const input = (overrides: Partial<CreateMemberInput> = {}): CreateMemberInput => ({
  userId: null,
  fullName: 'John Doe',
  cpf: VALID_CPF,
  cnpj: null,
  phoneCountryCode: '55',
  phoneAreaCode: '19',
  phoneNumber: '999887744',
  email: 'John.Doe@Example.com',
  addressStreet: 'Rua Teste',
  addressNumber: '17',
  addressComplement: null,
  addressNeighborhood: 'Centro',
  addressCity: 'Mogi Mirim',
  addressState: 'SP',
  addressZipCode: '13800000',
  addressCountry: 'Brasil',
  memberAffiliationType: 'STUDENT',
  ...overrides,
});

const fields = (fn: () => unknown): string[] => {
  try {
    fn();
  } catch (error) {
    if (error instanceof PeopleManagementDomainError) return error.validation.map((v) => v.field);
    throw error;
  }
  return [];
};

describe('documentos', () => {
  it('CPF e CNPJ com dígitos verificadores', () => {
    expect(isValidCpf(VALID_CPF)).toBe(true);
    expect(isValidCpf('52998224726')).toBe(false);
    expect(isValidCpf('11111111111')).toBe(false);
    expect(isValidCpf('123')).toBe(false);
    expect(isValidCnpj(VALID_CNPJ)).toBe(true);
    expect(isValidCnpj('11222333000182')).toBe(false);
    expect(isValidCnpj('00000000000000')).toBe(false);
  });
});

describe('UT-MEM-01 — Member.create', () => {
  const now = new Date('2026-12-08T12:00:00.000Z');

  it('cria ACTIVE com UUIDv7, e-mail normalizado e máscaras removidas', () => {
    const member = Member.create(input({ cpf: '529.982.247-25', cnpj: '11.222.333/0001-81', phoneNumber: '99988-7744' }), { now: () => now, generateId: () => 'id-1' });
    expect(member.toSnapshot()).toMatchObject({
      memberId: 'id-1',
      status: MemberStatus.ACTIVE,
      email: 'john.doe@example.com',
      cpf: VALID_CPF,
      cnpj: VALID_CNPJ,
      phoneNumber: '999887744',
      createdAt: now,
      updatedAt: now,
    });
  });

  it('fullName: normaliza espaços; aceita 3 e 150; rejeita vazio, só espaços, 2 e 151', () => {
    expect(Member.create(input({ fullName: '  John    da   Silva ' })).fullName).toBe('John da Silva');
    expect(Member.create(input({ fullName: 'Ana' })).fullName).toBe('Ana');
    expect(Member.create(input({ fullName: 'a'.repeat(150) })).fullName).toHaveLength(150);
    for (const fullName of ['', '   ', 'Al', 'a'.repeat(151)]) expect(fields(() => Member.create(input({ fullName })))).toEqual(['fullName']);
  });

  it('rejeita CPF/CNPJ inválidos e campos obrigatórios vazios, todos de uma vez', () => {
    expect(fields(() => Member.create(input({ cpf: '12345678900', cnpj: '123', addressCity: ' ', email: 'x', phoneAreaCode: '' })))).toEqual(
      expect.arrayContaining(['cpf', 'cnpj', 'addressCity', 'email', 'phoneAreaCode']),
    );
  });

  it('complemento vazio vira null', () => {
    expect(Member.create(input({ addressComplement: '  ' })).addressComplement).toBeNull();
  });
});

describe('UT-MEM-02 — linkUser', () => {
  it('vincula uma vez e rejeita sobrescrever', () => {
    const member = Member.create(input());
    member.linkUser('u-1');
    expect(member.userId).toBe('u-1');
    expect(() => member.linkUser('u-2')).toThrow(expect.objectContaining({ code: 'MEMBER_USER_ALREADY_LINKED' }));
  });
});

describe('UT-MEM-03 — inactivate / reactivate', () => {
  it('alterna e rejeita autotransições', () => {
    const member = Member.create(input());
    expect(() => member.reactivate()).toThrow(expect.objectContaining({ code: 'MEMBER_INVALID_STATUS_TRANSITION' }));
    member.inactivate();
    expect(member.status).toBe(MemberStatus.INACTIVE);
    expect(() => member.inactivate()).toThrow(expect.objectContaining({ code: 'MEMBER_INVALID_STATUS_TRANSITION' }));
    member.reactivate();
    expect(member.status).toBe(MemberStatus.ACTIVE);
  });
});

describe('updateDetails', () => {
  it('devolve só os campos que mudaram e não toca updatedAt sem mudança', () => {
    let clock = new Date('2026-12-08T12:00:00.000Z');
    const member = Member.create(input(), { now: () => clock });
    clock = new Date('2026-12-09T12:00:00.000Z');
    expect(member.updateDetails({ addressCity: 'Mogi Mirim', email: 'JOHN.DOE@example.com' })).toEqual([]);
    expect(member.updatedAt.toISOString()).toBe('2026-12-08T12:00:00.000Z');
    expect(member.updateDetails({ addressCity: 'Campinas', fullName: ' John  Doe ' })).toEqual(['addressCity']);
    expect(member.updatedAt.toISOString()).toBe('2026-12-09T12:00:00.000Z');
  });

  it('falha de validação não altera nada', () => {
    const member = Member.create(input());
    expect(fields(() => member.updateDetails({ addressCity: 'Campinas', email: 'ruim' }))).toEqual(['email']);
    expect(member.addressCity).toBe('Mogi Mirim');
  });
});

describe('MemberAccessPolicy', () => {
  it('só secretaria e coordenação gerenciam; secretaria não gerencia coordenador (ADR-014)', () => {
    expect(() => MemberAccessPolicy.assertCanManage('COORDINATOR', 'COORDINATOR', 'x')).not.toThrow();
    expect(() => MemberAccessPolicy.assertCanManage('ADMINISTRATIVE_STAFF', 'TEACHER', 'x')).not.toThrow();
    expect(() => MemberAccessPolicy.assertCanManage('ADMINISTRATIVE_STAFF', 'COORDINATOR', 'x')).toThrow(expect.objectContaining({ code: 'FORBIDDEN' }));
    expect(() => MemberAccessPolicy.assertCanManage('TEACHER', 'STUDENT', 'x')).toThrow(expect.objectContaining({ code: 'FORBIDDEN' }));
  });
});
