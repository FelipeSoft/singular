export type MemberAffiliationType =
  | 'STUDENT'
  | 'TEACHER'
  | 'COORDINATOR'
  | 'ADMINISTRATIVE_STAFF';

export type MemberStatus = 'ACTIVE' | 'INACTIVE';

export interface MemberSummary {
  memberId: string;
  userId: string | null;
  fullName: string;
  status: MemberStatus;
  role: MemberAffiliationType;
}

export interface ValidateTeacherForAssignmentInput {
  teacherId: string;
  correlationId: string;
}

export interface ValidateTeacherForAssignmentOutput {
  exists: boolean;
  isActive: boolean;
  isTeacher: boolean;
  member: MemberSummary | null;
}

export interface PeopleManagementTeacherValidation {
  validateTeacherForAssignment(
    input: ValidateTeacherForAssignmentInput,
  ): Promise<ValidateTeacherForAssignmentOutput>;
}