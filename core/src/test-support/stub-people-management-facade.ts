import type {
  MemberSummary,
  PeopleManagementMemberLookup,
} from '../modules/people-management/facades/member-lookup-contract';

/**
 * TODO(step5): substituir pela `PeopleManagementFacade` real quando o slice People Management existir.
 *
 * Stub ESTRITO (regra 1.2.2 de `04`): não aceita tudo. Valida a entrada como a Facade real faria,
 * só devolve membros semeados, devolve cópias, registra chamadas e permite injetar falha.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class StubPeopleManagementFacade implements PeopleManagementMemberLookup {
  readonly calls: Array<{ userId: string; correlationId: string }> = [];
  private readonly membersByUserId = new Map<string, MemberSummary>();
  private nextFailure: Error | null = null;

  seedMember(member: MemberSummary): this {
    if (member.userId === null) throw new Error('A member lookup seed requires a linked userId');
    const key = member.userId.toLowerCase();
    if (this.membersByUserId.has(key)) {
      throw new Error(`A member is already linked to userId ${member.userId}`);
    }
    this.membersByUserId.set(key, { ...member });
    return this;
  }

  failNextCallWith(error: Error): this {
    this.nextFailure = error;
    return this;
  }

  async findMemberByUserId(userId: string, correlationId: string): Promise<MemberSummary | null> {
    if (typeof userId !== 'string' || !UUID.test(userId)) throw new Error('Invalid userId: expected a UUID');
    if (typeof correlationId !== 'string' || !UUID.test(correlationId)) {
      throw new Error('Invalid correlationId: expected a UUID');
    }
    this.calls.push({ userId, correlationId });

    if (this.nextFailure) {
      const failure = this.nextFailure;
      this.nextFailure = null;
      throw failure;
    }
    const found = this.membersByUserId.get(userId.toLowerCase());
    return found ? { ...found } : null;
  }
}
