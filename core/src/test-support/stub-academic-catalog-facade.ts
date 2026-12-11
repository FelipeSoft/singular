import { validate as isUuid } from 'uuid';
import type {
  AcademicCatalogContract,
  GetAttendanceMinimumThresholdInput,
  GetAttendanceMinimumThresholdOutput,
  ValidateTeacherScopeInput,
  ValidateTeacherScopeOutput,
} from '../modules/academic-catalog/facades/academic-catalog-contract';
import type {
  AcademicCatalogClassroomEnrollmentContract, ClassroomGroupStatus, GetClassroomSeatStateInput,
  GetClassroomSeatStateOutput, GetTermMinimumRequirementsInput, ReleaseClassroomSeatInput, ReserveClassroomSeatInput,
  ReserveClassroomSeatOutput, TermMinimumRequirementsOutput, ValidateEnrollmentSelectionInput, ValidateEnrollmentSelectionOutput,
} from '../modules/academic-catalog/facades/classroom-enrollment-contract';
import type { TransactionContext } from '../shared/transaction-context';

interface ClassroomFixture {
  classroomGroupId: string;
  courseId: string;
  status: ClassroomGroupStatus;
  maxCapacity: number;
  enrolledCount: number;
  version: number;
  offerings: Record<string, { scheduleSlot: string; prerequisiteIds?: string[] }>;
}

interface TeacherScopeFixture {
  teacherId: string;
  classroomGroupId?: string;
  subjectId?: string;
}

function catalogError(code: string): Error {
  return Object.assign(new Error(code), { code });
}

export class StubAcademicCatalogFacade implements AcademicCatalogClassroomEnrollmentContract, AcademicCatalogContract {
  readonly selections: ValidateEnrollmentSelectionInput[] = [];
  readonly seatReads: GetClassroomSeatStateInput[] = [];
  readonly reserves: Array<{ input: ReserveClassroomSeatInput; transaction: TransactionContext | undefined }> = [];
  readonly releases: Array<{ input: ReleaseClassroomSeatInput; transaction: TransactionContext | undefined }> = [];
  readonly minimumReads: GetTermMinimumRequirementsInput[] = [];
  private readonly classrooms = new Map<string, ClassroomFixture>();
  private readonly courses = new Map<string, 'ACTIVE' | 'INACTIVE'>();
  private readonly minimums = new Map<string, TermMinimumRequirementsOutput>();
  private readonly teacherScopes: TeacherScopeFixture[] = [];
  private readonly attendanceMinimums = new Map<string, number>();
  private readonly commands = new Map<string, { type: 'reserve' | 'release'; target: string; result: ReserveClassroomSeatOutput }>();
  private nextReleaseFailure: Error | undefined;
  private nextReserveFailure: Error | undefined;

  seedCourse(courseId: string, status: 'ACTIVE' | 'INACTIVE' = 'ACTIVE'): this {
    this.courses.set(courseId, status);
    return this;
  }

  seedClassroom(classroom: ClassroomFixture): this {
    this.classrooms.set(classroom.classroomGroupId, structuredClone(classroom));
    return this;
  }

  seedMinimums(classroomGroupId: string, sortKey: number, minimums: TermMinimumRequirementsOutput): this {
    this.minimums.set(`${classroomGroupId}:${sortKey}`, structuredClone(minimums));
    return this;
  }

  seedTeacherScope(scope: TeacherScopeFixture): this {
    this.teacherScopes.push({ ...scope });
    return this;
  }

  seedAttendanceMinimumThreshold(
    minimumAttendancePercentage: number,
    scope: Pick<TeacherScopeFixture, 'classroomGroupId' | 'subjectId'> = {},
  ): this {
    this.attendanceMinimums.set(
      `${scope.classroomGroupId ?? '*'}:${scope.subjectId ?? '*'}`,
      minimumAttendancePercentage,
    );
    return this;
  }

  classroom(classroomGroupId: string): ClassroomFixture | undefined {
    return structuredClone(this.classrooms.get(classroomGroupId));
  }

  failNextReleaseWith(error: Error): this {
    this.nextReleaseFailure = error;
    return this;
  }

  failNextReserveWith(error: Error): this {
    this.nextReserveFailure = error;
    return this;
  }

  clear(): void {
    this.selections.length = 0;
    this.seatReads.length = 0;
    this.reserves.length = 0;
    this.releases.length = 0;
    this.minimumReads.length = 0;
    this.classrooms.clear();
    this.courses.clear();
    this.minimums.clear();
    this.teacherScopes.length = 0;
    this.attendanceMinimums.clear();
    this.commands.clear();
    this.nextReleaseFailure = undefined;
    this.nextReserveFailure = undefined;
  }

  async getAttendanceMinimumThreshold(
    input: GetAttendanceMinimumThresholdInput,
  ): Promise<GetAttendanceMinimumThresholdOutput> {
    this.validateIds(
      input.correlationId,
      ...(input.classroomGroupId ? [input.classroomGroupId] : []),
      ...(input.subjectId ? [input.subjectId] : []),
    );
    const exactKey = `${input.classroomGroupId ?? '*'}:${input.subjectId ?? '*'}`;
    const classroomKey = `${input.classroomGroupId ?? '*'}:*`;
    const subjectKey = `*:${input.subjectId ?? '*'}`;
    return {
      minimumAttendancePercentage:
        this.attendanceMinimums.get(exactKey) ??
        this.attendanceMinimums.get(classroomKey) ??
        this.attendanceMinimums.get(subjectKey) ??
        this.attendanceMinimums.get('*:*') ??
        75,
    };
  }

  async validateTeacherScope(
    input: ValidateTeacherScopeInput,
  ): Promise<ValidateTeacherScopeOutput> {
    this.validateIds(
      input.teacherId,
      input.correlationId,
      ...(input.classroomGroupId ? [input.classroomGroupId] : []),
      ...(input.subjectId ? [input.subjectId] : []),
    );
    const matches = this.teacherScopes.filter(
      (scope) =>
        scope.teacherId.toLowerCase() === input.teacherId.toLowerCase() &&
        (!input.classroomGroupId ||
          scope.classroomGroupId?.toLowerCase() ===
            input.classroomGroupId.toLowerCase()) &&
        (!input.subjectId ||
          scope.subjectId?.toLowerCase() === input.subjectId.toLowerCase()),
    );
    return {
      hasAccess: matches.length > 0,
      allowedClassroomGroupIds: [
        ...new Set(
          matches.flatMap((scope) =>
            scope.classroomGroupId ? [scope.classroomGroupId] : [],
          ),
        ),
      ],
      allowedSubjectIds: [
        ...new Set(
          matches.flatMap((scope) => (scope.subjectId ? [scope.subjectId] : [])),
        ),
      ],
    };
  }

  async validateEnrollmentSelection(input: ValidateEnrollmentSelectionInput): Promise<ValidateEnrollmentSelectionOutput> {
    this.validateIds(input.studentId, input.courseId, input.classroomGroupId, input.correlationId,
      ...input.subjectIds, ...(input.existingSubjectIds ?? []), ...(input.completedSubjectIds ?? []));
    if (input.subjectIds.length === 0 || !Number.isInteger(input.sortKey) || input.sortKey < 1) throw new Error('Invalid enrollment selection');
    this.selections.push(structuredClone(input));
    const course = this.courses.get(input.courseId);
    const room = this.classrooms.get(input.classroomGroupId);
    const result = { availableSeats: room ? room.maxCapacity - room.enrolledCount : 0, classroomVersion: room?.version ?? 0 };
    if (!course) return { ...result, isValid: false, failure: 'COURSE_NOT_FOUND', reasons: ['Course not found.'] };
    if (!room || room.courseId !== input.courseId) {
      return { ...result, isValid: false, failure: 'CLASSROOM_GROUP_NOT_FOUND', reasons: ['Classroom group not found.'] };
    }
    if (course !== 'ACTIVE' || room.status !== 'OPEN' || result.availableSeats < 1) {
      return { ...result, isValid: false, failure: 'UNAVAILABLE', reasons: ['Course or classroom group unavailable.'] };
    }
    const subjectIds = [...(input.existingSubjectIds ?? []), ...input.subjectIds];
    const slots = new Set<string>();
    const reasons: string[] = [];
    for (const subjectId of subjectIds) {
      const offering = room.offerings[subjectId];
      if (!offering) {
        reasons.push('Subject is not offered.');
        continue;
      }
      if (slots.has(offering.scheduleSlot)) reasons.push('Schedule conflict.');
      slots.add(offering.scheduleSlot);
      if (input.subjectIds.includes(subjectId)
        && offering.prerequisiteIds?.some((id) => !input.completedSubjectIds?.includes(id))) reasons.push('Prerequisite not completed.');
    }
    return { ...result, isValid: reasons.length === 0, failure: reasons.length ? 'INVALID_SUBJECTS' : null, reasons };
  }

  async getClassroomSeatState(input: GetClassroomSeatStateInput): Promise<GetClassroomSeatStateOutput> {
    this.validateIds(input.classroomGroupId, input.correlationId);
    this.seatReads.push({ ...input });
    const room = this.classrooms.get(input.classroomGroupId);
    return {
      classroomStatus: room?.status ?? null, classroomVersion: room?.version ?? null,
      availableSeats: room ? room.maxCapacity - room.enrolledCount : null,
    };
  }

  async reserveClassroomSeat(input: ReserveClassroomSeatInput, transaction?: TransactionContext): Promise<ReserveClassroomSeatOutput> {
    this.validateSeatCommand(input);
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) throw new Error('Invalid expectedVersion');
    this.reserves.push({ input: { ...input }, transaction });
    if (this.nextReserveFailure) {
      const error = this.nextReserveFailure;
      this.nextReserveFailure = undefined;
      throw error;
    }
    return this.updateSeat(input, 'reserve', input.allowInProgress === true);
  }

  async releaseClassroomSeat(input: ReleaseClassroomSeatInput, transaction?: TransactionContext): Promise<ReserveClassroomSeatOutput> {
    this.validateSeatCommand(input);
    this.releases.push({ input: { ...input }, transaction });
    if (this.nextReleaseFailure) {
      const error = this.nextReleaseFailure;
      this.nextReleaseFailure = undefined;
      throw error;
    }
    return this.updateSeat(input, 'release');
  }

  async getTermMinimumRequirements(input: GetTermMinimumRequirementsInput): Promise<TermMinimumRequirementsOutput> {
    this.validateIds(input.courseId, input.classroomGroupId, input.correlationId);
    if (!Number.isInteger(input.sortKey) || input.sortKey < 1) throw new Error('Invalid sortKey');
    this.minimumReads.push({ ...input });
    if (this.classrooms.get(input.classroomGroupId)?.courseId !== input.courseId) {
      throw catalogError('ACADEMIC_CATALOG_CLASSROOM_NOT_FOUND');
    }
    return structuredClone(this.minimums.get(`${input.classroomGroupId}:${input.sortKey}`)
      ?? { minSubjects: null, minCredits: null, creditsBySubjectId: null });
  }

  private validateIds(...ids: string[]): void {
    if (!ids.every(isUuid)) throw new Error('Expected UUID identifiers');
  }

  private validateSeatCommand(input: ReleaseClassroomSeatInput): void {
    this.validateIds(input.classroomGroupId, input.enrollmentId, input.correlationId, input.idempotencyKey);
    if (input.expectedVersion !== undefined && (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1)) {
      throw new Error('Invalid expectedVersion');
    }
  }

  private updateSeat(input: ReleaseClassroomSeatInput, type: 'reserve' | 'release', allowInProgress = false): ReserveClassroomSeatOutput {
    const target = `${input.classroomGroupId}:${input.enrollmentId}`;
    const previous = this.commands.get(input.idempotencyKey);
    if (previous) {
      if (previous.type !== type || previous.target !== target) throw catalogError('ACADEMIC_CATALOG_IDEMPOTENCY_KEY_CONFLICT');
      return { ...previous.result };
    }
    const room = this.classrooms.get(input.classroomGroupId);
    if (!room) throw catalogError('ACADEMIC_CATALOG_CLASSROOM_NOT_FOUND');
    if (input.expectedVersion !== undefined && input.expectedVersion !== room.version) {
      throw catalogError('ACADEMIC_CATALOG_OPTIMISTIC_LOCK_CONFLICT');
    }
    if (type === 'reserve') {
      const open = room.status === 'OPEN' || (allowInProgress && room.status === 'IN_PROGRESS');
      if (!open || this.courses.get(room.courseId) !== 'ACTIVE' || room.enrolledCount >= room.maxCapacity) {
        throw catalogError('ACADEMIC_CATALOG_COURSE_OR_CLASSROOM_INVALID');
      }
      room.enrolledCount++;
    } else if (room.enrolledCount > 0) {
      room.enrolledCount--;
    } else {
      throw catalogError('ACADEMIC_CATALOG_COURSE_OR_CLASSROOM_INVALID');
    }
    room.version++;
    const result = { classroomGroupId: room.classroomGroupId, enrolledCount: room.enrolledCount,
      availableSeats: room.maxCapacity - room.enrolledCount, classroomVersion: room.version };
    this.commands.set(input.idempotencyKey, { type, target, result });
    return { ...result };
  }
}
