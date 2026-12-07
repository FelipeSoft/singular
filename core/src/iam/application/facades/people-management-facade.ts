/** Minimal cross-BC read model required by IAM authentication; no People Management internals leak. */
export interface MemberSummary {
  memberId: string;
  userId: string;
  status: string;
  role?: string;
  roles?: readonly string[];
}

export interface PeopleManagementFacadeContract {
  findMemberByUserId(userId: string, correlationId: string): Promise<MemberSummary | null>;
}
