import type { MemberSummary } from './member-lookup-contract';

export interface ValidateMemberForEnrollmentInput {
  memberId: string;
  requiredRole: 'STUDENT';
  correlationId: string;
}

export interface ValidateMemberForEnrollmentOutput {
  exists: boolean;
  isActive: boolean;
  hasRequiredRole: boolean;
  member: (Omit<MemberSummary, 'userId'> & { userId: string | null }) | null;
}

export interface ValidateStudentMembershipInput {
  userId: string;
  memberId: string | null;
  targetStudentId: string;
  correlationId: string;
}

export interface ValidateStudentMembershipOutput {
  isValid: boolean;
  resolvedMemberId: string | null;
}

export interface MemberContact {
  memberId: string;
  fullName: string;
  email: string;
  phone: string;
}

export interface GetMemberContactsInput {
  memberIds: string[];
  correlationId: string;
}

export interface GetMemberContactsOutput {
  contacts: MemberContact[];
}

export interface PeopleManagementEnrollmentContract {
  validateMemberForEnrollment(input: ValidateMemberForEnrollmentInput): Promise<ValidateMemberForEnrollmentOutput>;
  validateStudentMembership(input: ValidateStudentMembershipInput): Promise<ValidateStudentMembershipOutput>;
  getMemberContacts(input: GetMemberContactsInput): Promise<GetMemberContactsOutput>;
}
