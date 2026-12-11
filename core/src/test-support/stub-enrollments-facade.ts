import type {
  EnrollmentsClassroomContract,
  HasActiveEnrollmentsForClassroomInput,
  HasActiveEnrollmentsForClassroomOutput,
  HasActiveEnrollmentsForSubjectInput,
  HasActiveEnrollmentsForSubjectOutput,
} from '../modules/enrollments/facades/classroom-enrollment-contract';
import type {
  ActiveStudentEnrollmentContract,
  ListActiveStudentsForClassroomSubjectInput,
  ListActiveStudentsForClassroomSubjectOutput,
  ValidateActiveStudentEnrollmentInput,
  ValidateActiveStudentEnrollmentOutput,
} from '../modules/enrollments/facades/enrollments-contract';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface SeededActiveEnrollment {
  enrollmentId: string;
  studentId: string;
  classroomGroupId: string;
  subjectIds: string[];
  status:
    | 'PENDING'
    | 'ACTIVE'
    | 'LOCKED'
    | 'CANCELED'
    | 'COMPLETED'
    | 'FAILED';
}

export interface EnrollmentsFacadeCall {
  method: 'validateActiveStudentEnrollment';
  input: ValidateActiveStudentEnrollmentInput;
}

/**
 * Stub estrito para as consultas de matrícula usadas por Academic Catalog e Attendance.
 */
export class StubEnrollmentsFacade
  implements EnrollmentsClassroomContract, ActiveStudentEnrollmentContract
{
  readonly classroomCalls: HasActiveEnrollmentsForClassroomInput[] = [];
  readonly subjectCalls: HasActiveEnrollmentsForSubjectInput[] = [];

  private readonly activeClassroomCounts = new Map<string, number>();
  private readonly activeSubjectCounts = new Map<string, number>();
  private readonly enrollments: SeededActiveEnrollment[] = [];
  private readonly calls: EnrollmentsFacadeCall[] = [];
  private nextFailure: Error | null = null;
  private injectedError: Error | null = null;

  seedClassroomActiveEnrollments(
    classroomGroupId: string,
    count: number,
  ): this {
    this.activeClassroomCounts.set(
      classroomGroupId.toLowerCase(),
      Math.max(0, count),
    );
    return this;
  }

  seedSubjectActiveEnrollments(
    courseId: string,
    subjectId: string,
    count: number,
  ): this {
    this.activeSubjectCounts.set(
      `${courseId.toLowerCase()}:${subjectId.toLowerCase()}`,
      Math.max(0, count),
    );
    return this;
  }

  seedEnrollment(enrollment: SeededActiveEnrollment): this {
    this.enrollments.push({
      ...enrollment,
      subjectIds: [...enrollment.subjectIds],
    });
    return this;
  }

  failNextCallWith(error: Error): this {
    this.nextFailure = error;
    return this;
  }

  injectFailure(error: Error | null): void {
    this.injectedError = error;
  }

  clear(): void {
    this.classroomCalls.length = 0;
    this.subjectCalls.length = 0;
    this.calls.length = 0;
    this.activeClassroomCounts.clear();
    this.activeSubjectCounts.clear();
    this.enrollments.length = 0;
    this.nextFailure = null;
    this.injectedError = null;
  }

  getRecordedCalls(): readonly EnrollmentsFacadeCall[] {
    return this.calls.map((call) => ({
      ...call,
      input: { ...call.input },
    }));
  }

  async hasActiveEnrollmentsForClassroom(
    input: HasActiveEnrollmentsForClassroomInput,
  ): Promise<HasActiveEnrollmentsForClassroomOutput> {
    this.validateIds(
      input.classroomGroupId,
      input.correlationId,
      ...(input.subjectId ? [input.subjectId] : []),
    );
    this.classroomCalls.push({ ...input });
    this.failIfRequested();

    const activeEnrollmentCount =
      this.activeClassroomCounts.get(input.classroomGroupId.toLowerCase()) ?? 0;
    return {
      hasActiveEnrollments: activeEnrollmentCount > 0,
      activeEnrollmentCount,
    };
  }

  async hasActiveEnrollmentsForSubject(
    input: HasActiveEnrollmentsForSubjectInput,
  ): Promise<HasActiveEnrollmentsForSubjectOutput> {
    this.validateIds(input.courseId, input.subjectId, input.correlationId);
    this.subjectCalls.push({ ...input });
    this.failIfRequested();

    const key = `${input.courseId.toLowerCase()}:${input.subjectId.toLowerCase()}`;
    const activeEnrollmentCount = this.activeSubjectCounts.get(key) ?? 0;
    return {
      hasActiveEnrollments: activeEnrollmentCount > 0,
      activeEnrollmentCount,
    };
  }

  async listActiveStudentsForClassroomSubject(
    input: ListActiveStudentsForClassroomSubjectInput,
  ): Promise<ListActiveStudentsForClassroomSubjectOutput> {
    this.validateIds(
      input.classroomGroupId,
      input.subjectId,
      input.correlationId,
    );
    this.failIfRequested();

    const activeStudentIds = [
      ...new Set(
        this.enrollments
          .filter(
            (enrollment) =>
              enrollment.status === 'ACTIVE' &&
              enrollment.classroomGroupId.toLowerCase() ===
                input.classroomGroupId.toLowerCase() &&
              enrollment.subjectIds.some(
                (subjectId) =>
                  subjectId.toLowerCase() === input.subjectId.toLowerCase(),
              ),
          )
          .map((enrollment) => enrollment.studentId),
      ),
    ];
    return { activeStudentIds, totalCount: activeStudentIds.length };
  }

  async validateActiveStudentEnrollment(
    input: ValidateActiveStudentEnrollmentInput,
  ): Promise<ValidateActiveStudentEnrollmentOutput> {
    this.validateIds(
      input.studentId,
      input.classroomGroupId,
      input.correlationId,
      ...(input.subjectId ? [input.subjectId] : []),
    );
    this.calls.push({
      method: 'validateActiveStudentEnrollment',
      input: { ...input },
    });
    this.failIfRequested();

    const match = this.enrollments.find(
      (enrollment) =>
        enrollment.status === 'ACTIVE' &&
        enrollment.studentId.toLowerCase() === input.studentId.toLowerCase() &&
        enrollment.classroomGroupId.toLowerCase() ===
          input.classroomGroupId.toLowerCase() &&
        (!input.subjectId ||
          enrollment.subjectIds.some(
            (subjectId) =>
              subjectId.toLowerCase() === input.subjectId?.toLowerCase(),
          )),
    );
    return {
      hasActiveEnrollment: Boolean(match),
      enrollmentId: match?.enrollmentId ?? null,
    };
  }

  private validateIds(...ids: string[]): void {
    if (!ids.every((id) => typeof id === 'string' && UUID_PATTERN.test(id))) {
      throw new Error('Expected UUID identifiers');
    }
  }

  private failIfRequested(): void {
    if (this.nextFailure) {
      const error = this.nextFailure;
      this.nextFailure = null;
      throw error;
    }
    if (this.injectedError) {
      throw this.injectedError;
    }
  }
}
