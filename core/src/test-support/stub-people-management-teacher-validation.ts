import type {
  MemberSummary,
  PeopleManagementTeacherValidation,
  ValidateTeacherForAssignmentInput,
  ValidateTeacherForAssignmentOutput,
} from '../modules/people-management/facades/teacher-validation-contract';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * TODO(step5): substituir pela `PeopleManagementFacade` real quando o slice People Management existir.
 *
 * Stub estrito da costura `PeopleManagementFacade.validateTeacherForAssignment` (ADR-023, spec §4.4.14).
 */
export class StubPeopleManagementTeacherValidation implements PeopleManagementTeacherValidation {
  readonly calls: ValidateTeacherForAssignmentInput[] = [];
  private readonly membersById = new Map<string, MemberSummary>();
  private nextFailure: Error | null = null;

  seedMember(member: MemberSummary): this {
    this.membersById.set(member.memberId.toLowerCase(), { ...member });
    return this;
  }

  failNextCallWith(error: Error): this {
    this.nextFailure = error;
    return this;
  }

  async validateTeacherForAssignment(
    input: ValidateTeacherForAssignmentInput,
  ): Promise<ValidateTeacherForAssignmentOutput> {
    if (typeof input.teacherId !== 'string' || !UUID_PATTERN.test(input.teacherId)) {
      throw new Error('Invalid teacherId: expected a UUID');
    }
    if (typeof input.correlationId !== 'string' || !UUID_PATTERN.test(input.correlationId)) {
      throw new Error('Invalid correlationId: expected a UUID');
    }

    this.calls.push({ ...input });

    if (this.nextFailure) {
      const failure = this.nextFailure;
      this.nextFailure = null;
      throw failure;
    }

    const found = this.membersById.get(input.teacherId.toLowerCase());
    if (!found) {
      return {
        exists: false,
        isActive: false,
        isTeacher: false,
        member: null,
      };
    }

    const isActive = found.status === 'ACTIVE';
    const isTeacher = found.roles.includes('TEACHER');

    return {
      exists: true,
      isActive,
      isTeacher,
      member: { ...found },
    };
  }
}