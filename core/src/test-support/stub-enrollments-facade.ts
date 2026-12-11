import { validate as isUuid } from 'uuid';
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
  status?: 'PENDING' | 'ACTIVE' | 'LOCKED' | 'CANCELED' | 'COMPLETED' | 'FAILED';
  courseId?: string;
}

export interface EnrollmentsFacadeCall {
  method: 'validateActiveStudentEnrollment';
  input: ValidateActiveStudentEnrollmentInput;
}

export interface EnrollmentsLessonConsumerFacade
  extends ActiveStudentEnrollmentContract {
  listActiveStudentsForClassroomSubject(
    input: ListActiveStudentsForClassroomSubjectInput,
  ): Promise<ListActiveStudentsForClassroomSubjectOutput>;
}

export class StubEnrollmentsFacade
  implements
    EnrollmentsClassroomContract,
    ActiveStudentEnrollmentContract
{
  readonly classroomCalls: HasActiveEnrollmentsForClassroomInput[] = [];
  readonly subjectCalls: HasActiveEnrollmentsForSubjectInput[] = [];
  readonly listActiveStudentsCalls: ListActiveStudentsForClassroomSubjectInput[] = [];
  readonly validateActiveEnrollmentCalls: ValidateActiveStudentEnrollmentInput[] = [];

  private readonly activeStudentsByKey = new Map<string, string[]>();
  private readonly activeClassroomCounts = new Map<string, number>();
  private readonly activeSubjectCounts = new Map<string, number>();
  private readonly enrollments: SeededActiveEnrollment[] = [];
  private readonly calls: EnrollmentsFacadeCall[] = [];
  private nextFailure: Error | null = null;
  private injectedError: Error | null = null;

  seedActiveStudents(
    classroomGroupId: string,
    subjectId: string,
    studentIds: string[],
  ): this {
    this.validateIds(classroomGroupId, subjectId, ...studentIds);
    this.activeStudentsByKey.set(
      `${classroomGroupId.toLowerCase()}::${subjectId.toLowerCase()}`,
      [...studentIds],
    );
    return this;
  }

  seedClassroomActiveEnrollments(
    classroomGroupId: string,
    count: number,
  ): this {
    this.validateIds(classroomGroupId);
    this.validateCount(count);
    this.activeClassroomCounts.set(classroomGroupId.toLowerCase(), count);
    return this;
  }

  seedActiveEnrollment(params: {
    studentId: string;
    classroomGroupId: string;
    enrollmentId: string;
    subjectIds?: string[] | null;
    courseId?: string;
  }): this {
    this.seedEnrollment({
      enrollmentId: params.enrollmentId,
      studentId: params.studentId,
      classroomGroupId: params.classroomGroupId,
      subjectIds: params.subjectIds ? [...params.subjectIds] : [],
      status: 'ACTIVE',
      ...(params.courseId && { courseId: params.courseId }),
    });
    return this;
  }

  seedSubjectActiveEnrollments(
    courseId: string,
    subjectId: string,
    count: number,
  ): this {
    this.validateIds(courseId, subjectId);
    this.validateCount(count);
    this.activeSubjectCounts.set(
      `${courseId.toLowerCase()}:${subjectId.toLowerCase()}`,
      count,
    );
    return this;
  }

  seedEnrollment(enrollment: SeededActiveEnrollment): this {
    this.validateIds(
      enrollment.enrollmentId,
      enrollment.studentId,
      enrollment.classroomGroupId,
      ...(enrollment.courseId ? [enrollment.courseId] : []),
      ...enrollment.subjectIds,
    );
    this.enrollments.push({
      ...enrollment,
      status: enrollment.status ?? 'ACTIVE',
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
    this.listActiveStudentsCalls.length = 0;
    this.validateActiveEnrollmentCalls.length = 0;
    this.calls.length = 0;
    this.activeStudentsByKey.clear();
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
    this.consumeFailure();

    const key = input.classroomGroupId.toLowerCase();
    const activeEnrollmentCount =
      this.activeClassroomCounts.get(key) ??
      this.enrollments.filter(
        (enrollment) =>
          enrollment.status === 'ACTIVE' &&
          enrollment.classroomGroupId.toLowerCase() === key &&
          (!input.subjectId ||
            enrollment.subjectIds.some(
              (subjectId) =>
                subjectId.toLowerCase() === input.subjectId?.toLowerCase(),
            )),
      ).length;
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
    this.consumeFailure();

    const key = `${input.courseId.toLowerCase()}:${input.subjectId.toLowerCase()}`;
    const activeEnrollmentCount =
      this.activeSubjectCounts.get(key) ??
      this.enrollments.filter(
        (enrollment) =>
          enrollment.status === 'ACTIVE' &&
          enrollment.courseId?.toLowerCase() === input.courseId.toLowerCase() &&
          enrollment.subjectIds.some(
            (subjectId) => subjectId.toLowerCase() === input.subjectId.toLowerCase(),
          ),
      ).length;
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
    this.listActiveStudentsCalls.push({ ...input });
    this.consumeFailure();

    const key = `${input.classroomGroupId.toLowerCase()}::${input.subjectId.toLowerCase()}`;
    const seededStudents = this.activeStudentsByKey.get(key) ?? [];
    const enrolledStudents = this.enrollments
      .filter(
        (enrollment) =>
          enrollment.status === 'ACTIVE' &&
          enrollment.classroomGroupId.toLowerCase() ===
            input.classroomGroupId.toLowerCase() &&
          enrollment.subjectIds.some(
            (subjectId) => subjectId.toLowerCase() === input.subjectId.toLowerCase(),
          ),
      )
      .map((enrollment) => enrollment.studentId);
    const activeStudentIds = [...new Set([...seededStudents, ...enrolledStudents])];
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
    this.validateActiveEnrollmentCalls.push({ ...input });
    this.calls.push({
      method: 'validateActiveStudentEnrollment',
      input: { ...input },
    });
    this.consumeFailure();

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
    if (!ids.every((id) => isUuid(id) && UUID_PATTERN.test(id))) {
      throw new Error('Expected UUID identifiers');
    }
  }

  private validateCount(count: number): void {
    if (!Number.isInteger(count) || count < 0) {
      throw new Error('Count must be a non-negative integer');
    }
  }

  private consumeFailure(): void {
    if (this.nextFailure) {
      const error = this.nextFailure;
      this.nextFailure = null;
      throw error;
    }
    if (this.injectedError) throw this.injectedError;
  }
}
