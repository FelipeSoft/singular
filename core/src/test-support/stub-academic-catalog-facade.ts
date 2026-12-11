import { validate as isUuid } from 'uuid';
import type {
  AcademicCatalogContract,
  GetAttendanceMinimumThresholdInput,
  GetAttendanceMinimumThresholdOutput,
  ValidateTeacherScopeInput as AttendanceTeacherScopeInput,
  ValidateTeacherScopeOutput as AttendanceTeacherScopeOutput,
} from '../modules/academic-catalog/facades/academic-catalog-contract';
import type {
  AcademicCatalogClassroomEnrollmentContract,
  ClassroomGroupStatus,
  GetClassroomSeatStateInput,
  GetClassroomSeatStateOutput,
  GetTermMinimumRequirementsInput,
  ReleaseClassroomSeatInput,
  ReserveClassroomSeatInput,
  ReserveClassroomSeatOutput,
  TermMinimumRequirementsOutput,
  ValidateEnrollmentSelectionInput,
  ValidateEnrollmentSelectionOutput,
} from '../modules/academic-catalog/facades/classroom-enrollment-contract';
import type {
  AcademicCatalogContract as AcademicCatalogOperationsContract,
  GetLessonDisplayLabelsInput,
  GetLessonDisplayLabelsOutput,
  LessonDisplayLabel,
  ValidateClassroomAndSubjectForLessonInput,
  ValidateClassroomAndSubjectForLessonOutput,
  ValidateTeacherScopeInput as LessonTeacherScopeInput,
  ValidateTeacherScopeOutput as LessonTeacherScopeOutput,
} from '../modules/academic-catalog/facades/academic-catalog-operations-contract';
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

export class StubAcademicCatalogFacade
  implements AcademicCatalogClassroomEnrollmentContract, AcademicCatalogContract
{
  readonly selections: ValidateEnrollmentSelectionInput[] = [];
  readonly seatReads: GetClassroomSeatStateInput[] = [];
  readonly reserves: Array<{
    input: ReserveClassroomSeatInput;
    transaction: TransactionContext | undefined;
  }> = [];
  readonly releases: Array<{
    input: ReleaseClassroomSeatInput;
    transaction: TransactionContext | undefined;
  }> = [];
  readonly minimumReads: GetTermMinimumRequirementsInput[] = [];
  readonly validateTeacherScopeCalls: AttendanceTeacherScopeInput[] = [];

  private readonly classrooms = new Map<string, ClassroomFixture>();
  private readonly courses = new Map<string, 'ACTIVE' | 'INACTIVE'>();
  private readonly minimums = new Map<string, TermMinimumRequirementsOutput>();
  private readonly teacherScopes: TeacherScopeFixture[] = [];
  private readonly attendanceMinimums = new Map<string, number>();
  private readonly lessonDisplayLabels = new Map<string, LessonDisplayLabel>();
  private readonly commands = new Map<
    string,
    { type: 'reserve' | 'release'; target: string; result: ReserveClassroomSeatOutput }
  >();
  private nextReleaseFailure: Error | undefined;
  private nextReserveFailure: Error | undefined;

  seedCourse(courseId: string, status: 'ACTIVE' | 'INACTIVE' = 'ACTIVE'): this {
    this.validateIds(courseId);
    this.courses.set(courseId.toLowerCase(), status);
    return this;
  }

  seedClassroom(classroom: ClassroomFixture): this {
    this.validateIds(classroom.classroomGroupId, classroom.courseId);
    this.classrooms.set(classroom.classroomGroupId.toLowerCase(), structuredClone(classroom));
    return this;
  }

  seedMinimums(
    classroomGroupId: string,
    sortKey: number,
    minimums: TermMinimumRequirementsOutput,
  ): this {
    this.minimums.set(`${classroomGroupId.toLowerCase()}:${sortKey}`, structuredClone(minimums));
    return this;
  }

  seedTeacherScope(scope: TeacherScopeFixture): this {
    this.validateIds(
      scope.teacherId,
      ...(scope.classroomGroupId ? [scope.classroomGroupId] : []),
      ...(scope.subjectId ? [scope.subjectId] : []),
    );
    this.teacherScopes.push({ ...scope });
    return this;
  }

  seedAttendanceMinimumThreshold(
    minimumAttendancePercentage: number,
    scope: Pick<TeacherScopeFixture, 'classroomGroupId' | 'subjectId'> = {},
  ): this {
    if (
      !Number.isFinite(minimumAttendancePercentage) ||
      minimumAttendancePercentage < 0 ||
      minimumAttendancePercentage > 100
    ) {
      throw new Error('Invalid minimumAttendancePercentage');
    }
    this.attendanceMinimums.set(
      `${scope.classroomGroupId?.toLowerCase() ?? '*'}:${scope.subjectId?.toLowerCase() ?? '*'}`,
      minimumAttendancePercentage,
    );
    return this;
  }

  seedLessonDisplayLabel(
    label: Omit<LessonDisplayLabel, 'courseName' | 'subjectName' | 'academicTerm' | 'sortKey'> &
      Partial<Pick<LessonDisplayLabel, 'courseName' | 'subjectName' | 'academicTerm' | 'sortKey'>>,
  ): this {
    this.validateIds(label.classroomGroupId, label.subjectId);
    const key = `${label.classroomGroupId.toLowerCase()}:${label.subjectId.toLowerCase()}`;
    this.lessonDisplayLabels.set(key, {
      ...label,
      courseName: label.courseName ?? null,
      subjectName: label.subjectName ?? null,
      academicTerm: label.academicTerm ?? null,
      sortKey: label.sortKey ?? null,
    });
    return this;
  }

  classroom(classroomGroupId: string): ClassroomFixture | undefined {
    const classroom = this.classrooms.get(classroomGroupId.toLowerCase());
    return classroom ? structuredClone(classroom) : undefined;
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
    this.validateTeacherScopeCalls.length = 0;
    this.classrooms.clear();
    this.courses.clear();
    this.minimums.clear();
    this.teacherScopes.length = 0;
    this.attendanceMinimums.clear();
    this.lessonDisplayLabels.clear();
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
    const exactKey = `${input.classroomGroupId?.toLowerCase() ?? '*'}:${input.subjectId?.toLowerCase() ?? '*'}`;
    const classroomKey = `${input.classroomGroupId?.toLowerCase() ?? '*'}:*`;
    const subjectKey = `*:${input.subjectId?.toLowerCase() ?? '*'}`;
    return {
      minimumAttendancePercentage:
        this.attendanceMinimums.get(exactKey) ??
        this.attendanceMinimums.get(classroomKey) ??
        this.attendanceMinimums.get(subjectKey) ??
        this.attendanceMinimums.get('*:*') ??
        75,
      sourceScope: 'DEFAULT',
      notes: null,
    };
  }

  async getLessonDisplayLabels(
    input: GetLessonDisplayLabelsInput,
  ): Promise<GetLessonDisplayLabelsOutput> {
    this.validateIds(
      input.correlationId,
      ...input.selections.flatMap((selection) => [selection.classroomGroupId, selection.subjectId]),
    );
    return {
      labels: input.selections.map((selection) =>
        this.lessonDisplayLabels.get(
          `${selection.classroomGroupId.toLowerCase()}:${selection.subjectId.toLowerCase()}`,
        ) ?? {
          ...selection,
          courseName: null,
          subjectName: null,
          academicTerm: null,
          sortKey: null,
        },
      ),
    };
  }

  async validateTeacherScope(
    input: AttendanceTeacherScopeInput,
  ): Promise<AttendanceTeacherScopeOutput> {
    this.validateIds(
      input.teacherId,
      input.correlationId,
      ...(input.classroomGroupId ? [input.classroomGroupId] : []),
      ...(input.subjectId ? [input.subjectId] : []),
    );
    this.validateTeacherScopeCalls.push({ ...input });
    const matches = this.teacherScopes.filter(
      (scope) =>
        scope.teacherId.toLowerCase() === input.teacherId.toLowerCase() &&
        (!input.classroomGroupId ||
          scope.classroomGroupId?.toLowerCase() === input.classroomGroupId.toLowerCase()) &&
        (!input.subjectId ||
          scope.subjectId?.toLowerCase() === input.subjectId.toLowerCase()),
    );
    return {
      isAuthorized: matches.length > 0,
      allowedClassroomGroupIds: [
        ...new Set(matches.flatMap((scope) => scope.classroomGroupId ? [scope.classroomGroupId] : [])),
      ],
      allowedSubjectIds: [
        ...new Set(matches.flatMap((scope) => scope.subjectId ? [scope.subjectId] : [])),
      ],
      reason: matches.length > 0 ? null : 'Teacher is not assigned to the requested scope',
    };
  }

  async validateEnrollmentSelection(
    input: ValidateEnrollmentSelectionInput,
  ): Promise<ValidateEnrollmentSelectionOutput> {
    this.validateIds(
      input.studentId,
      input.courseId,
      input.classroomGroupId,
      input.correlationId,
      ...input.subjectIds,
      ...(input.existingSubjectIds ?? []),
      ...(input.completedSubjectIds ?? []),
    );
    if (input.subjectIds.length === 0 || !Number.isInteger(input.sortKey) || input.sortKey < 1) {
      throw new Error('Invalid enrollment selection');
    }
    this.selections.push(structuredClone(input));
    const course = this.courses.get(input.courseId.toLowerCase());
    const room = this.classrooms.get(input.classroomGroupId.toLowerCase());
    const result = {
      availableSeats: room ? room.maxCapacity - room.enrolledCount : 0,
      classroomVersion: room?.version ?? 0,
    };
    if (!course) {
      return { ...result, isValid: false, failure: 'COURSE_NOT_FOUND', reasons: ['Course not found.'] };
    }
    if (!room || room.courseId.toLowerCase() !== input.courseId.toLowerCase()) {
      return {
        ...result,
        isValid: false,
        failure: 'CLASSROOM_GROUP_NOT_FOUND',
        reasons: ['Classroom group not found.'],
      };
    }
    if (course !== 'ACTIVE' || room.status !== 'OPEN' || result.availableSeats < 1) {
      return {
        ...result,
        isValid: false,
        failure: 'UNAVAILABLE',
        reasons: ['Course or classroom group unavailable.'],
      };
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
      if (
        input.subjectIds.includes(subjectId) &&
        offering.prerequisiteIds?.some((id) => !input.completedSubjectIds?.includes(id))
      ) {
        reasons.push('Prerequisite not completed.');
      }
    }
    return {
      ...result,
      isValid: reasons.length === 0,
      failure: reasons.length ? 'INVALID_SUBJECTS' : null,
      reasons,
    };
  }

  async getClassroomSeatState(
    input: GetClassroomSeatStateInput,
  ): Promise<GetClassroomSeatStateOutput> {
    this.validateIds(input.classroomGroupId, input.correlationId);
    this.seatReads.push({ ...input });
    const room = this.classrooms.get(input.classroomGroupId.toLowerCase());
    return {
      classroomStatus: room?.status ?? null,
      classroomVersion: room?.version ?? null,
      availableSeats: room ? room.maxCapacity - room.enrolledCount : null,
    };
  }

  async reserveClassroomSeat(
    input: ReserveClassroomSeatInput,
    transaction?: TransactionContext,
  ): Promise<ReserveClassroomSeatOutput> {
    this.validateSeatCommand(input);
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw new Error('Invalid expectedVersion');
    }
    this.reserves.push({ input: { ...input }, transaction });
    if (this.nextReserveFailure) {
      const error = this.nextReserveFailure;
      this.nextReserveFailure = undefined;
      throw error;
    }
    return this.updateSeat(input, 'reserve', input.allowInProgress === true);
  }

  async releaseClassroomSeat(
    input: ReleaseClassroomSeatInput,
    transaction?: TransactionContext,
  ): Promise<ReserveClassroomSeatOutput> {
    this.validateSeatCommand(input);
    this.releases.push({ input: { ...input }, transaction });
    if (this.nextReleaseFailure) {
      const error = this.nextReleaseFailure;
      this.nextReleaseFailure = undefined;
      throw error;
    }
    return this.updateSeat(input, 'release');
  }

  async getTermMinimumRequirements(
    input: GetTermMinimumRequirementsInput,
  ): Promise<TermMinimumRequirementsOutput> {
    this.validateIds(input.courseId, input.classroomGroupId, input.correlationId);
    if (!Number.isInteger(input.sortKey) || input.sortKey < 1) {
      throw new Error('Invalid sortKey');
    }
    this.minimumReads.push({ ...input });
    if (
      this.classrooms.get(input.classroomGroupId.toLowerCase())?.courseId.toLowerCase() !==
      input.courseId.toLowerCase()
    ) {
      throw catalogError('ACADEMIC_CATALOG_CLASSROOM_NOT_FOUND');
    }
    return structuredClone(
      this.minimums.get(`${input.classroomGroupId.toLowerCase()}:${input.sortKey}`) ??
        { minSubjects: null, minCredits: null, creditsBySubjectId: null },
    );
  }

  private validateIds(...ids: string[]): void {
    if (!ids.every(isUuid)) throw new Error('Expected UUID identifiers');
  }

  private validateSeatCommand(
    input: ReserveClassroomSeatInput | ReleaseClassroomSeatInput,
  ): void {
    this.validateIds(
      input.classroomGroupId,
      input.enrollmentId,
      input.correlationId,
      input.idempotencyKey,
    );
    if (
      input.expectedVersion !== undefined &&
      (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1)
    ) {
      throw new Error('Invalid expectedVersion');
    }
  }

  private updateSeat(
    input: ReserveClassroomSeatInput | ReleaseClassroomSeatInput,
    type: 'reserve' | 'release',
    allowInProgress = false,
  ): ReserveClassroomSeatOutput {
    const target = `${input.classroomGroupId}:${input.enrollmentId}`;
    const previous = this.commands.get(input.idempotencyKey);
    if (previous) {
      if (previous.type !== type || previous.target !== target) {
        throw catalogError('ACADEMIC_CATALOG_IDEMPOTENCY_KEY_CONFLICT');
      }
      return { ...previous.result };
    }
    const room = this.classrooms.get(input.classroomGroupId.toLowerCase());
    if (!room) throw catalogError('ACADEMIC_CATALOG_CLASSROOM_NOT_FOUND');
    if (input.expectedVersion !== undefined && input.expectedVersion !== room.version) {
      throw catalogError('ACADEMIC_CATALOG_OPTIMISTIC_LOCK_CONFLICT');
    }
    if (type === 'reserve') {
      const open = room.status === 'OPEN' || (allowInProgress && room.status === 'IN_PROGRESS');
      if (
        !open ||
        this.courses.get(room.courseId.toLowerCase()) !== 'ACTIVE' ||
        room.enrolledCount >= room.maxCapacity
      ) {
        throw catalogError('ACADEMIC_CATALOG_COURSE_OR_CLASSROOM_INVALID');
      }
      room.enrolledCount++;
    } else if (room.enrolledCount > 0) {
      room.enrolledCount--;
    } else {
      throw catalogError('ACADEMIC_CATALOG_COURSE_OR_CLASSROOM_INVALID');
    }
    room.version++;
    const result = {
      classroomGroupId: room.classroomGroupId,
      enrolledCount: room.enrolledCount,
      availableSeats: room.maxCapacity - room.enrolledCount,
      classroomVersion: room.version,
    };
    this.commands.set(input.idempotencyKey, { type, target, result });
    return { ...result };
  }
}

export type {
  ValidateClassroomAndSubjectForLessonInput,
  ValidateClassroomAndSubjectForLessonOutput,
  LessonTeacherScopeInput,
  LessonTeacherScopeOutput,
};

export class AcademicCatalogLessonConsumerFacade
  implements Pick<AcademicCatalogOperationsContract, 'validateClassroomAndSubjectForLesson' | 'validateTeacherScope' | 'getLessonDisplayLabels'>
{
  private readonly lessonOfferings = new Map<
    string,
    {
      classroomStatus: string;
      assignedTeacherId: string | null;
      isValid?: boolean;
      reasons?: string[];
    }
  >();
  private readonly teacherScopes: TeacherScopeFixture[] = [];
  private readonly lessonDisplayLabels = new Map<string, LessonDisplayLabel>();

  readonly validateTeacherScopeCalls: LessonTeacherScopeInput[] = [];

  setClassroomValidation(params: {
    isValid?: boolean;
    classroomStatus: string;
    isTeacherAssigned?: boolean;
    reasons?: string[];
    classroomGroupId?: string;
    subjectId?: string;
    assignedTeacherId?: string | null;
  }): void {
    const key = `${params.classroomGroupId ?? '*'}:${params.subjectId ?? '*'}`;
    this.lessonOfferings.set(key, {
      classroomStatus: params.classroomStatus,
      assignedTeacherId:
        params.assignedTeacherId !== undefined
          ? params.assignedTeacherId
          : params.isTeacherAssigned === false
            ? null
            : 'assigned-teacher',
      ...(params.isValid !== undefined && { isValid: params.isValid }),
      ...(params.reasons !== undefined && { reasons: [...params.reasons] }),
    });
  }

  seedTeacherScope(scope: TeacherScopeFixture): this {
    this.teacherScopes.push({ ...scope });
    return this;
  }

  seedLessonDisplayLabel(label: LessonDisplayLabel): this {
    this.lessonDisplayLabels.set(
      `${label.classroomGroupId.toLowerCase()}:${label.subjectId.toLowerCase()}`,
      { ...label },
    );
    return this;
  }

  async getLessonDisplayLabels(input: GetLessonDisplayLabelsInput): Promise<GetLessonDisplayLabelsOutput> {
    return {
      labels: input.selections.map((selection) =>
        this.lessonDisplayLabels.get(
          `${selection.classroomGroupId.toLowerCase()}:${selection.subjectId.toLowerCase()}`,
        ) ?? {
          ...selection,
          courseName: null,
          subjectName: null,
          academicTerm: null,
          sortKey: null,
        },
      ),
    };
  }

  async validateClassroomAndSubjectForLesson(
    input: ValidateClassroomAndSubjectForLessonInput,
  ): Promise<ValidateClassroomAndSubjectForLessonOutput> {
    const entry =
      this.lessonOfferings.get(`${input.classroomGroupId}:${input.subjectId}`) ??
      this.lessonOfferings.get('*:*');
    if (!entry) {
      return {
        isValid: true,
        classroomStatus: 'OPEN',
        isTeacherAssigned: true,
        assignedTeacherId: input.teacherId ?? null,
        reasons: [],
      };
    }
    const teacherMatches =
      input.teacherId === undefined || input.teacherId === null
        ? true
        : entry.assignedTeacherId === 'assigned-teacher' ||
          entry.assignedTeacherId === input.teacherId;
    const isValid =
      entry.isValid ??
      (entry.classroomStatus !== 'CLOSED' &&
        entry.classroomStatus !== 'CANCELED' &&
        teacherMatches);
    return {
      isValid,
      classroomStatus: entry.classroomStatus,
      isTeacherAssigned: teacherMatches,
      assignedTeacherId: entry.assignedTeacherId === 'assigned-teacher'
        ? input.teacherId ?? null
        : entry.assignedTeacherId,
      reasons: entry.reasons ? [...entry.reasons] : [],
    };
  }

  async validateTeacherScope(
    input: LessonTeacherScopeInput,
  ): Promise<LessonTeacherScopeOutput> {
    this.validateTeacherScopeCalls.push({
      ...input,
      ...(input.classroomGroupIds && { classroomGroupIds: [...input.classroomGroupIds] }),
      ...(input.subjectIds && { subjectIds: [...input.subjectIds] }),
    });
    const matches = this.teacherScopes.filter(
      (scope) =>
        scope.teacherId.toLowerCase() === input.teacherId.toLowerCase() &&
        (!input.classroomGroupId ||
          scope.classroomGroupId?.toLowerCase() === input.classroomGroupId.toLowerCase()) &&
        (!input.subjectId ||
          scope.subjectId?.toLowerCase() === input.subjectId.toLowerCase()),
    );
    return {
      isAuthorized: matches.length > 0 || this.teacherScopes.length === 0,
      allowedClassroomGroupIds: [
        ...new Set(matches.flatMap((scope) => scope.classroomGroupId ? [scope.classroomGroupId] : [])),
      ],
      allowedSubjectIds: [
        ...new Set(matches.flatMap((scope) => scope.subjectId ? [scope.subjectId] : [])),
      ],
      reason: matches.length > 0 || this.teacherScopes.length === 0
        ? null
        : 'Teacher is not assigned to the requested scope',
    };
  }
}
