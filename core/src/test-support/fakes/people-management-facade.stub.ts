import type {
  MemberSummary,
  PeopleManagementFacadeContract,
} from '../../iam/application/facades/people-management-facade';

/** Deterministic, typed external-BC stub for IAM application/integration tests. */
export class PeopleManagementFacadeStub implements PeopleManagementFacadeContract {
  private readonly membersByUserId = new Map<string, MemberSummary>();
  private readonly failuresByUserId = new Map<string, Error>();
  readonly calls: Array<{ userId: string; correlationId: string }> = [];

  givenMember(member: MemberSummary): this {
    this.membersByUserId.set(member.userId, { ...member });
    this.failuresByUserId.delete(member.userId);
    return this;
  }

  givenNoMember(userId: string): this {
    this.membersByUserId.delete(userId);
    this.failuresByUserId.delete(userId);
    return this;
  }

  givenFailure(userId: string, error: Error): this {
    this.membersByUserId.delete(userId);
    this.failuresByUserId.set(userId, error);
    return this;
  }

  async findMemberByUserId(userId: string, correlationId: string): Promise<MemberSummary | null> {
    this.calls.push({ userId, correlationId });
    const failure = this.failuresByUserId.get(userId);
    if (failure) throw failure;
    const member = this.membersByUserId.get(userId);
    return member ? { ...member } : null;
  }
}
