import type { TransactionContext } from '../shared/transaction-context';

export interface ListActiveStudentsForClassroomSubjectInput {
  classroomGroupId: string;
  subjectId: string;
  correlationId: string;
}

export interface ListActiveStudentsForClassroomSubjectOutput {
  activeStudentIds: string[];
  totalCount: number;
}

export interface ValidateActiveStudentEnrollmentInput {
  studentId: string;
  classroomGroupId: string;
  subjectId?: string | null;
  correlationId: string;
}

export interface ValidateActiveStudentEnrollmentOutput {
  hasActiveEnrollment: boolean;
  enrollmentId: string | null;
}

export interface EnrollmentsLessonConsumerFacade {
  listActiveStudentsForClassroomSubject(
    input: ListActiveStudentsForClassroomSubjectInput,
    transaction?: TransactionContext,
  ): Promise<ListActiveStudentsForClassroomSubjectOutput>;
  validateActiveStudentEnrollment(
    input: ValidateActiveStudentEnrollmentInput,
    transaction?: TransactionContext,
  ): Promise<ValidateActiveStudentEnrollmentOutput>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class StubEnrollmentsFacade implements EnrollmentsLessonConsumerFacade {
  readonly listActiveStudentsCalls: ListActiveStudentsForClassroomSubjectInput[] = [];
  readonly validateActiveEnrollmentCalls: ValidateActiveStudentEnrollmentInput[] = [];

  private readonly activeStudentsByKey = new Map<string, string[]>();
  private readonly activeEnrollmentsByStudentClassroom = new Map<
    string,
    { enrollmentId: string; subjectIds: Set<string> | null }
  >();
  private nextFailure: Error | null = null;

  seedActiveStudents(
    classroomGroupId: string,
    subjectId: string,
    studentIds: string[],
  ): this {
    this.activeStudentsByKey.set(
      `${classroomGroupId.toLowerCase()}::${subjectId.toLowerCase()}`,
      [...studentIds],
    );
    return this;
  }

  seedActiveEnrollment(params: {
    studentId: string;
    classroomGroupId: string;
    enrollmentId: string;
    subjectIds?: string[] | null;
  }): this {
    const key = `${params.studentId.toLowerCase()}::${params.classroomGroupId.toLowerCase()}`;
    this.activeEnrollmentsByStudentClassroom.set(key, {
      enrollmentId: params.enrollmentId,
      subjectIds: params.subjectIds ? new Set(params.subjectIds.map((id) => id.toLowerCase())) : null,
    });
    return this;
  }

  failNextCallWith(error: Error): this {
    this.nextFailure = error;
    return this;
  }

  private consumeFailure(): void {
    if (this.nextFailure) {
      const failure = this.nextFailure;
      this.nextFailure = null;
      throw failure;
    }
  }

  async listActiveStudentsForClassroomSubject(
    input: ListActiveStudentsForClassroomSubjectInput,
  ): Promise<ListActiveStudentsForClassroomSubjectOutput> {
    if (!UUID.test(input.classroomGroupId)) {
      throw new Error('Invalid classroomGroupId: expected a UUID');
    }
    if (!UUID.test(input.subjectId)) {
      throw new Error('Invalid subjectId: expected a UUID');
    }
    if (!UUID.test(input.correlationId)) {
      throw new Error('Invalid correlationId: expected a UUID');
    }
    this.listActiveStudentsCalls.push({ ...input });
    this.consumeFailure();

    const students =
      this.activeStudentsByKey.get(
        `${input.classroomGroupId.toLowerCase()}::${input.subjectId.toLowerCase()}`,
      ) ?? [];
    return {
      activeStudentIds: [...students],
      totalCount: students.length,
    };
  }

  async validateActiveStudentEnrollment(
    input: ValidateActiveStudentEnrollmentInput,
  ): Promise<ValidateActiveStudentEnrollmentOutput> {
    if (!UUID.test(input.studentId)) {
      throw new Error('Invalid studentId: expected a UUID');
    }
    if (!UUID.test(input.classroomGroupId)) {
      throw new Error('Invalid classroomGroupId: expected a UUID');
    }
    if (input.subjectId !== undefined && input.subjectId !== null && !UUID.test(input.subjectId)) {
      throw new Error('Invalid subjectId: expected a UUID');
    }
    if (!UUID.test(input.correlationId)) {
      throw new Error('Invalid correlationId: expected a UUID');
    }
    this.validateActiveEnrollmentCalls.push({ ...input });
    this.consumeFailure();

    const key = `${input.studentId.toLowerCase()}::${input.classroomGroupId.toLowerCase()}`;
    const entry = this.activeEnrollmentsByStudentClassroom.get(key);
    if (!entry) {
      return { hasActiveEnrollment: false, enrollmentId: null };
    }
    if (input.subjectId && entry.subjectIds && !entry.subjectIds.has(input.subjectId.toLowerCase())) {
      return { hasActiveEnrollment: false, enrollmentId: null };
    }
    return { hasActiveEnrollment: true, enrollmentId: entry.enrollmentId };
  }
}