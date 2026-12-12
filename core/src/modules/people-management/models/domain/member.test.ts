import { describe, expect, it } from 'vitest';
import { Member, isValidCnpj, isValidCpf, normalizeFullName } from './member';
import { MemberAffiliationType } from './member-affiliation-type';
import { MemberStatus } from './member-status';
import { PeopleManagementDomainError } from './member-domain-error';

const validInput = () => ({
  userId: null,
  fullName: 'John Doe',
  cpf: '52998224725',
  cnpj: null,
  phoneCountryCode: '55',
  phoneAreaCode: '19',
  phoneNumber: '999887744',
  email: 'john.doe@example.com',
  addressStreet: 'Rua Teste',
  addressNumber: '17',
  addressComplement: null,
  addressNeighborhood: 'Centro',
  addressCity: 'Mogi Mirim',
  addressState: 'SP',
  addressZipCode: '13800000',
  addressCountry: 'Brasil',
  memberAffiliationTypes: [MemberAffiliationType.STUDENT] as MemberAffiliationType[],
});

describe('UT-MEM-01 — Criação de membro', () => {
  it('normaliza nome, CPF, CNPJ e e-mail e cria ACTIVE com UUIDv7', () => {
    const member = Member.create({ ...validInput(), fullName: '  John   Doe  ', cnpj: '11222333000181' });
    expect(member.fullName).toBe(normalizeFullName('  John   Doe  '));
    expect(member.cnpj).toBe('11222333000181');
    expect(member.status).toBe(MemberStatus.ACTIVE);
    expect(member.memberId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  });

  it('permite CPF e CNPJ simultaneamente', () => {
    expect(() => Member.create({ ...validInput(), cnpj: '11222333000181' })).not.toThrow();
  });

  it('aceita CNPJ repetido em instâncias diferentes', () => {
    expect(Member.create({ ...validInput(), cnpj: '11222333000181' }).cnpj)
      .toBe(Member.create({ ...validInput(), cpf: '11144477735', cnpj: '11222333000181' }).cnpj);
  });

  it('exige CPF válido e normalizado', () => {
    expect(isValidCpf('52998224725')).toBe(true);
    expect(isValidCpf('11111111111')).toBe(false);
    expect(() => Member.create({ ...validInput(), cpf: '11111111111' })).toThrow(PeopleManagementDomainError);
  });

  it('valida CNPJ opcional', () => {
    expect(isValidCnpj('11222333000181')).toBe(true);
    expect(() => Member.create({ ...validInput(), cnpj: '11111111111111' })).toThrow(PeopleManagementDomainError);
  });
});

describe('UT-MEM-02/03 — vínculo e ciclo de vida', () => {
  it('vincula uma única vez', () => {
    const member = Member.create(validInput());
    member.linkUser(uuid(), MemberAffiliationType.STUDENT);
    expect(() => member.linkUser(uuid(), MemberAffiliationType.STUDENT)).toThrow(PeopleManagementDomainError);
  });

  it('alterna status e rejeita autotransições', () => {
    const member = Member.create(validInput());
    member.inactivate();
    expect(member.status).toBe(MemberStatus.INACTIVE);
    expect(() => member.inactivate()).toThrow(PeopleManagementDomainError);
    member.reactivate();
    expect(member.status).toBe(MemberStatus.ACTIVE);
  });

  it('bloqueia alteração de CPF e permite CNPJ atualizado', () => {
    const member = Member.create(validInput());
    expect(() => member.updateDetails({ cpf: '52998224725' } as never)).toThrow(PeopleManagementDomainError);
    member.updateDetails({ cnpj: '11222333000181' });
    expect(member.cnpj).toBe('11222333000181');
  });
});

describe('Multi-vínculo (2026-12-12) — uma pessoa com vários vínculos', () => {
  it('cria com vários vínculos, sem repetir, mantendo o principal em primeiro', () => {
    const member = Member.create({
      ...validInput(),
      memberAffiliationTypes: [MemberAffiliationType.TEACHER, MemberAffiliationType.STUDENT, MemberAffiliationType.TEACHER],
    });
    expect(member.memberAffiliationTypes).toEqual([MemberAffiliationType.TEACHER, MemberAffiliationType.STUDENT]);
    expect(member.primaryAffiliationType).toBe(MemberAffiliationType.TEACHER);
    expect(member.hasAffiliation(MemberAffiliationType.STUDENT)).toBe(true);
  });

  it('exige pelo menos um vínculo válido', () => {
    expect(() => Member.create({ ...validInput(), memberAffiliationTypes: [] })).toThrow(PeopleManagementDomainError);
    expect(() => Member.create({ ...validInput(), memberAffiliationTypes: ['ADMIN' as never] })).toThrow(PeopleManagementDomainError);
  });

  it('professor passa a ser também aluno sem duplicar o cadastro', () => {
    const member = Member.create({ ...validInput(), memberAffiliationTypes: [MemberAffiliationType.TEACHER] });
    const memberId = member.memberId;
    expect(member.replaceAffiliationTypes([MemberAffiliationType.TEACHER, MemberAffiliationType.STUDENT]).changed).toBe(true);
    expect(member.memberId).toBe(memberId);
    expect(member.memberAffiliationTypes).toEqual([MemberAffiliationType.TEACHER, MemberAffiliationType.STUDENT]);
  });

  it('lista igual não altera nada; lista vazia e pessoa inativa são recusadas', () => {
    const member = Member.create(validInput());
    expect(member.replaceAffiliationTypes([MemberAffiliationType.STUDENT]).changed).toBe(false);
    expect(() => member.replaceAffiliationTypes([])).toThrow(PeopleManagementDomainError);
    member.inactivate();
    expect(() => member.replaceAffiliationTypes([MemberAffiliationType.TEACHER])).toThrow(PeopleManagementDomainError);
  });

  it('uma conta por role: uma conta para cada vínculo, nunca duas no mesmo vínculo', () => {
    const member = Member.create({ ...validInput(), memberAffiliationTypes: [MemberAffiliationType.TEACHER, MemberAffiliationType.STUDENT] });
    member.linkUser('0195a1b2-c3d4-7000-8000-000000000901', MemberAffiliationType.TEACHER);
    member.linkUser('0195a1b2-c3d4-7000-8000-000000000902', MemberAffiliationType.STUDENT);
    expect(member.accounts).toEqual([
      { userId: '0195a1b2-c3d4-7000-8000-000000000901', role: 'TEACHER' },
      { userId: '0195a1b2-c3d4-7000-8000-000000000902', role: 'STUDENT' },
    ]);
    expect(() => member.linkUser('0195a1b2-c3d4-7000-8000-000000000903', MemberAffiliationType.STUDENT)).toThrow(PeopleManagementDomainError);
    expect(() => member.linkUser('0195a1b2-c3d4-7000-8000-000000000903', MemberAffiliationType.COORDINATOR)).toThrow(PeopleManagementDomainError);
  });

  it('retirar o vínculo desliga a conta dele', () => {
    const member = Member.create({ ...validInput(), memberAffiliationTypes: [MemberAffiliationType.TEACHER, MemberAffiliationType.STUDENT] });
    member.linkUser('0195a1b2-c3d4-7000-8000-000000000902', MemberAffiliationType.STUDENT);
    const result = member.replaceAffiliationTypes([MemberAffiliationType.TEACHER]);
    expect(result.unlinkedAccounts).toEqual([{ userId: '0195a1b2-c3d4-7000-8000-000000000902', role: 'STUDENT' }]);
    expect(member.accounts).toEqual([]);
  });

  it('updateDetails não muda vínculos (há operação própria)', () => {
    const member = Member.create(validInput());
    expect(() => member.updateDetails({ memberAffiliationTypes: ['TEACHER'] } as never)).toThrow(PeopleManagementDomainError);
  });
});

function uuid(): string {
  return '0195a1b2-c3d4-7000-8000-000000000800';
}
