import { v7 as uuidv7 } from 'uuid';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { StubPeopleManagementFacade } from './stub-people-management-facade';

const correlationId = randomUUID();
const userId = randomUUID();
const member = { memberId: randomUUID(), userId, fullName: 'Prof. Teste', status: 'ACTIVE', roles: ['TEACHER'] } as { memberId: string; userId: string; fullName: string; status: 'ACTIVE'; roles: ('TEACHER')[] };

it('IT-FAC-27 limita o lote, omite IDs desconhecidos e formata apenas os campos de contato', async () => {
  const people = new StubPeopleManagementFacade();
  const ids = Array.from({ length: 100 }, () => uuidv7());
  const formats = [
    ['999998888', '+55 (19) 9 9999-8888'],
    ['99998888', '+55 (19) 9999-8888'],
    ['1234567', '+55 (19) 1234567'],
  ] as const;
  for (const [index, [phoneNumber]] of formats.entries()) {
    const memberId = ids[index]!;
    people.seedMember({
      memberId,
      userId: null,
      role: 'STUDENT',
      status: 'ACTIVE',
      fullName: 'Aluno',
      email: 'student@example.test',
      phoneCountryCode: '55',
      phoneAreaCode: '19',
      phoneNumber,
    } as Parameters<StubPeopleManagementFacade['seedMember']>[0]);
  }
  await expect(people.getMemberContacts({ memberIds: [], correlationId })).rejects.toThrow();
  await expect(people.getMemberContacts({ memberIds: [...ids, uuidv7()] as never, correlationId })).rejects.toThrow();
  await expect(people.getMemberContacts({ memberIds: [ids[0]!] as never, correlationId })).resolves.toEqual({
    contacts: [{ memberId: ids[0], fullName: 'Aluno', email: 'student@example.test', phone: formats[0][1] }],
  });
  const { contacts } = await people.getMemberContacts({ memberIds: ids as never, correlationId });
  expect(contacts).toEqual(formats.map(([, phone], index) => ({ memberId: ids[index], phone, fullName: 'Aluno', email: 'student@example.test' })));
  contacts[0]!.phone = 'mutated';
  expect((await people.getMemberContacts({ memberIds: [ids[0]!], correlationId })).contacts[0]?.phone as string).toEqual(formats[0][1]);
});

describe('StubPeopleManagementFacade (stub ESTRITO de findMemberByUserId — TODO(step5): trocar pela Facade real)', () => {
  it('devolve o membro semeado para o userId e null para quem não tem vínculo (sem aceitar tudo)', async () => {
    const stub = new StubPeopleManagementFacade().seedMember(member);
    expect(await stub.findMemberByUserId(userId, correlationId)).toEqual(member);
    expect(await stub.findMemberByUserId(randomUUID(), correlationId)).toBeNull();
  });

  it('devolve cópia: mutar o resultado não altera o membro semeado', async () => {
    const stub = new StubPeopleManagementFacade().seedMember(member);
    const found = (await stub.findMemberByUserId(userId, correlationId))!;
    (found as { status: string }).status = 'INACTIVE';
    expect((await stub.findMemberByUserId(userId, correlationId))!.status).toBe('ACTIVE');
  });

  it('membro vinculado INACTIVE é devolvido como tal (o login NÃO é bloqueado por isso — B4)', async () => {
    const stub = new StubPeopleManagementFacade().seedMember({ ...member, status: 'INACTIVE' });
    expect((await stub.findMemberByUserId(userId, correlationId))!.status).toBe('INACTIVE');
  });

  it('valida a entrada como a Facade real: userId e correlationId precisam ser UUID', async () => {
    const stub = new StubPeopleManagementFacade();
    await expect(stub.findMemberByUserId('lixo', correlationId)).rejects.toThrow(/userId/);
    await expect(stub.findMemberByUserId(userId, '')).rejects.toThrow(/correlationId/);
  });

  it('registra as chamadas para asserções (userId + correlationId)', async () => {
    const stub = new StubPeopleManagementFacade();
    await stub.findMemberByUserId(userId, correlationId);
    await stub.findMemberByUserId(userId, correlationId);
    expect(stub.calls).toEqual([{ userId, correlationId }, { userId, correlationId }]);
  });

  it('permite injetar falha (People indisponível) e voltar ao normal', async () => {
    const stub = new StubPeopleManagementFacade().seedMember(member);
    const boom = new Error('people down');
    stub.failNextCallWith(boom);
    await expect(stub.findMemberByUserId(userId, correlationId)).rejects.toBe(boom);
    expect(await stub.findMemberByUserId(userId, correlationId)).toEqual(member);
  });

  it('semear dois membros para o mesmo userId é erro (um usuário tem no máximo um vínculo)', () => {
    const stub = new StubPeopleManagementFacade().seedMember(member);
    expect(() => stub.seedMember({ ...member, memberId: randomUUID() })).toThrow(/already/i);
  });
});
