export interface ValidateTeacherForAssignmentInput {
  teacherId: string;
  correlationId: string;
}

export interface ValidateTeacherForAssignmentOutput {
  exists: boolean;
  isActive: boolean;
  isTeacher: boolean;
  member: {
    memberId: string;
    userId: string | null;
    fullName: string;
    status: 'ACTIVE' | 'INACTIVE';
    role: 'STUDENT' | 'TEACHER' | 'COORDINATOR' | 'ADMINISTRATIVE_STAFF';
  } | null;
}

export interface PeopleManagementTeacherValidationFacade {
  validateTeacherForAssignment(
    input: ValidateTeacherForAssignmentInput,
  ): Promise<ValidateTeacherForAssignmentOutput>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class StubLessonsPeopleManagementFacade
  implements PeopleManagementTeacherValidationFacade
{
  readonly calls: ValidateTeacherForAssignmentInput[] = [];
  private readonly teachersById = new Map<
    string,
    ValidateTeacherForAssignmentOutput['member']
  >();
  private nextFailure: Error | null = null;

  seedTeacher(
    member: NonNullable<ValidateTeacherForAssignmentOutput['member']>,
  ): this {
    this.teachersById.set(member.memberId.toLowerCase(), { ...member });
    return this;
  }

  failNextCallWith(error: Error): this {
    this.nextFailure = error;
    return this;
  }

  async validateTeacherForAssignment(
    input: ValidateTeacherForAssignmentInput,
  ): Promise<ValidateTeacherForAssignmentOutput> {
    if (!UUID.test(input.teacherId)) {
      throw new Error('Invalid teacherId: expected a UUID');
    }
    if (!UUID.test(input.correlationId)) {
      throw new Error('Invalid correlationId: expected a UUID');
    }
    this.calls.push({ ...input });

    if (this.nextFailure) {
      const failure = this.nextFailure;
      this.nextFailure = null;
      throw failure;
    }

    const member = this.teachersById.get(input.teacherId.toLowerCase());
    if (!member) {
      return {
        exists: false,
        isActive: false,
        isTeacher: false,
        member: null,
      };
    }

    return {
      exists: true,
      isActive: member.status === 'ACTIVE',
      isTeacher: member.role === 'TEACHER',
      member: { ...member },
    };
  }
}