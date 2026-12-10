import type {
  EnrollmentsClassroomContract,
  HasActiveEnrollmentsForClassroomInput,
  HasActiveEnrollmentsForClassroomOutput,
  HasActiveEnrollmentsForSubjectInput,
  HasActiveEnrollmentsForSubjectOutput,
} from '../modules/enrollments/facades/classroom-enrollment-contract';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * TODO(step5): substituir pela `EnrollmentsFacade` real quando o slice Enrollments existir.
 *
 * Stub estrito das costuras `EnrollmentsFacade.hasActiveEnrollmentsForClassroom` e
 * `EnrollmentsFacade.hasActiveEnrollmentsForSubject` (ADR-023, spec §4.1.18).
 */
export class StubEnrollmentsFacade implements EnrollmentsClassroomContract {
  readonly classroomCalls: HasActiveEnrollmentsForClassroomInput[] = [];
  readonly subjectCalls: HasActiveEnrollmentsForSubjectInput[] = [];

  private readonly activeClassroomCounts = new Map<string, number>();
  private readonly activeSubjectCounts = new Map<string, number>();
  private nextFailure: Error | null = null;

  seedClassroomActiveEnrollments(classroomGroupId: string, count: number): this {
    this.activeClassroomCounts.set(classroomGroupId.toLowerCase(), Math.max(0, count));
    return this;
  }

  seedSubjectActiveEnrollments(courseId: string, subjectId: string, count: number): this {
    this.activeSubjectCounts.set(
      `${courseId.toLowerCase()}:${subjectId.toLowerCase()}`,
      Math.max(0, count),
    );
    return this;
  }

  failNextCallWith(error: Error): this {
    this.nextFailure = error;
    return this;
  }

  async hasActiveEnrollmentsForClassroom(
    input: HasActiveEnrollmentsForClassroomInput,
  ): Promise<HasActiveEnrollmentsForClassroomOutput> {
    if (typeof input.classroomGroupId !== 'string' || !UUID_PATTERN.test(input.classroomGroupId)) {
      throw new Error('Invalid classroomGroupId: expected a UUID');
    }
    if (typeof input.correlationId !== 'string' || !UUID_PATTERN.test(input.correlationId)) {
      throw new Error('Invalid correlationId: expected a UUID');
    }

    this.classroomCalls.push({ ...input });

    if (this.nextFailure) {
      const failure = this.nextFailure;
      this.nextFailure = null;
      throw failure;
    }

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
    if (typeof input.courseId !== 'string' || !UUID_PATTERN.test(input.courseId)) {
      throw new Error('Invalid courseId: expected a UUID');
    }
    if (typeof input.subjectId !== 'string' || !UUID_PATTERN.test(input.subjectId)) {
      throw new Error('Invalid subjectId: expected a UUID');
    }
    if (typeof input.correlationId !== 'string' || !UUID_PATTERN.test(input.correlationId)) {
      throw new Error('Invalid correlationId: expected a UUID');
    }

    this.subjectCalls.push({ ...input });

    if (this.nextFailure) {
      const failure = this.nextFailure;
      this.nextFailure = null;
      throw failure;
    }

    const key = `${input.courseId.toLowerCase()}:${input.subjectId.toLowerCase()}`;
    const activeEnrollmentCount = this.activeSubjectCounts.get(key) ?? 0;

    return {
      hasActiveEnrollments: activeEnrollmentCount > 0,
      activeEnrollmentCount,
    };
  }
}