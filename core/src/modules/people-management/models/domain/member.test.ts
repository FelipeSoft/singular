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
  memberAffiliationType: MemberAffiliationType.STUDENT,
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
    member.linkUser(uuid());
    expect(() => member.linkUser(uuid())).toThrow(PeopleManagementDomainError);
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

function uuid(): string {
  return '0195a1b2-c3d4-7000-8000-000000000800';
}
