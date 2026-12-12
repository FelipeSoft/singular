import type { TransactionContext } from '../../../shared/transaction-context';
import {
  ClassroomGroup,
  doScheduleSlotsOverlap,
  type ClassroomGroupProps,
  type ClassroomGroupStatus,
} from '../models/domain/classroom-group';
import { AcademicCatalogDomainError } from '../models/domain/academic-catalog-domain-error';
import type { CourseRepository } from '../models/repositories/course-repository';
import type { ClassroomGroupRepository } from '../models/repositories/classroom-group-repository';
import type { SubjectRepository } from '../models/repositories/subject-repository';
import type {
  AcademicCatalogContract,
  AttendanceMinimumThresholdOutput,
  GetAttendanceMinimumThresholdInput,
  GetClassroomSeatStateInput,
  GetClassroomSeatStateOutput,
  GetClassroomOccupancyForReportInput,
  GetClassroomOccupancyForReportOutput,
  GetLessonDisplayLabelsInput,
  GetLessonDisplayLabelsOutput,
  GetTermMinimumRequirementsInput,
  ReleaseClassroomSeatInput,
  ReleaseClassroomSeatOutput,
  ReserveClassroomSeatInput,
  ReserveClassroomSeatOutput,
  TermMinimumRequirementsOutput,
  ValidateClassroomAndSubjectForLessonInput,
  ValidateClassroomAndSubjectForLessonOutput,
  ValidateEnrollmentSelectionInput,
  ValidateEnrollmentSelectionOutput,
  ValidateTeacherScopeInput,
  ValidateTeacherScopeOutput,
} from './academic-catalog-operations-contract';

const DEFAULT_MIN_ATTENDANCE_PERCENTAGE = 75;

function withTransaction(transaction: TransactionContext | undefined) {
  return transaction === undefined ? {} : { transaction };
}

/**
 * Facade pública do contexto Academic Catalog (spec §4.6.30, ADR-023).
 */
export class AcademicCatalogFacade implements AcademicCatalogContract {
  constructor(
    private readonly courseRepository: CourseRepository,
    private readonly subjectRepository: SubjectRepository,
    private readonly classroomGroupRepository: ClassroomGroupRepository,
  ) {}

  async validateEnrollmentSelection(
    input: ValidateEnrollmentSelectionInput,
  ): Promise<ValidateEnrollmentSelectionOutput> {
    const reasons: string[] = [];
    const issues: Array<{ field: string; message: string }> = [];
    // Cada motivo também vira uma entrada estruturada, para que o cliente consiga
    // explicar ao usuário qual disciplina falhou e por quê.
    const fail = (field: string, message: string): void => {
      reasons.push(message);
      issues.push({ field, message });
    };

    const [course, group] = await Promise.all([
      this.courseRepository.findById(input.courseId),
      this.classroomGroupRepository.findById(input.classroomGroupId),
    ]);

    if (!course) {
      fail('courseId', `Course ${input.courseId} not found`);
    } else if (course.status !== 'ACTIVE') {
      fail('courseId.status', `Course ${input.courseId} is not ACTIVE`);
    }

    let availableSeats = 0;
    let classroomVersion = 0;

    if (!group) {
      fail('classroomGroupId', `Classroom group ${input.classroomGroupId} not found`);
    } else {
      availableSeats = group.availableSeats;
      classroomVersion = group.version;

      if (group.courseId !== input.courseId) {
        fail('classroomGroupId.courseId', `Classroom group ${input.classroomGroupId} does not belong to course ${input.courseId}`);
      }
      if (group.status !== 'OPEN') {
        fail('classroomGroupId.status', `Classroom group ${input.classroomGroupId} is not OPEN (status: ${group.status})`);
      }
      if (group.availableSeats <= 0) {
        fail('classroomGroupId.availableSeats', `Classroom group ${input.classroomGroupId} has insufficient available seats`);
      }
    }

    const offeredBySubjectId = new Map(
      (group?.offerings ?? []).map((offering) => [offering.subjectId, offering]),
    );
    const completedSet = new Set(input.completedSubjectIds ?? []);
    const courseSubjectsById = new Map(
      (course?.subjects ?? []).map((subject) => [subject.subjectId, subject]),
    );

    const selectedSlots: string[] = [];
    for (const existingSubjectId of input.existingSubjectIds ?? []) {
      const existingOffering = offeredBySubjectId.get(existingSubjectId);
      if (existingOffering) {
        selectedSlots.push(existingOffering.scheduleSlot);
      }
    }

    for (const subjectId of input.subjectIds) {
      const offering = offeredBySubjectId.get(subjectId);
      if (!offering) {
        fail(`subjectIds.${subjectId}.offering`, `Subject ${subjectId} is not offered in classroom group ${input.classroomGroupId}`);
        continue;
      }

      const subject = courseSubjectsById.get(subjectId);
      const prerequisites = subject?.prerequisiteSubjectIds ?? [];
      for (const prereqId of prerequisites) {
        if (!completedSet.has(prereqId)) {
          fail(`subjectIds.${subjectId}.prerequisites.${prereqId}`, `Prerequisite ${prereqId} not completed for subject ${subjectId}`);
        }
      }

      for (const occupiedSlot of selectedSlots) {
        if (doScheduleSlotsOverlap(occupiedSlot, offering.scheduleSlot)) {
          fail(
            `subjectIds.${subjectId}.scheduleSlot`,
            `Schedule conflict detected for subject ${subjectId} on slot ${offering.scheduleSlot}`,
          );
          break;
        }
      }
      selectedSlots.push(offering.scheduleSlot);
    }

    return {
      isValid: reasons.length === 0,
      availableSeats,
      classroomVersion,
      failure: !course
        ? 'COURSE_NOT_FOUND'
        : !group
          ? 'CLASSROOM_GROUP_NOT_FOUND'
          : reasons.length === 0
            ? null
            : reasons.some((reason) => reason.includes('insufficient available seats') ||
                reason.includes('is not OPEN'))
              ? 'UNAVAILABLE'
              : 'INVALID_SUBJECTS',
      reasons,
      issues,
    };
  }

  async reserveClassroomSeat(
    input: ReserveClassroomSeatInput,
  ): Promise<ReserveClassroomSeatOutput> {
    const repo = input.transaction
      ? this.classroomGroupRepository.withTransaction(input.transaction)
      : this.classroomGroupRepository;

    const group = await repo.findById(input.classroomGroupId);
    if (!group) {
      throw new Error(`Classroom group ${input.classroomGroupId} not found`);
    }

    const allowedStatuses = input.allowInProgress ? new Set(['OPEN', 'IN_PROGRESS']) : new Set(['OPEN']);
    if (!allowedStatuses.has(group.status)) {
      throw new Error(
        `Classroom group ${input.classroomGroupId} is in status ${group.status} and cannot reserve seat`,
      );
    }

    group.reserveSeat();
    const saved = await repo.saveWithOptimisticLock(group, input.expectedVersion, {
      aggregateType: 'CLASSROOM_GROUP',
      aggregateId: group.classroomGroupId,
      eventType: 'ClassroomSeatReserved',
      actorId: input.enrollmentId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
      details: {
        enrollmentId: input.enrollmentId,
        enrolledCount: savedEnrolledCount(group),
      },
    });

    return {
      classroomGroupId: saved.classroomGroupId,
      enrolledCount: saved.enrolledCount,
      availableSeats: saved.availableSeats,
      classroomVersion: saved.version,
    };
  }

  async releaseClassroomSeat(
    input: ReleaseClassroomSeatInput,
  ): Promise<ReleaseClassroomSeatOutput> {
    const repo = input.transaction
      ? this.classroomGroupRepository.withTransaction(input.transaction)
      : this.classroomGroupRepository;

    const group = await repo.findById(input.classroomGroupId);
    if (!group) {
      throw new Error(`Classroom group ${input.classroomGroupId} not found`);
    }

    group.releaseSeat();
    const expectedVersion = input.expectedVersion ?? group.version - 1;
    const saved = await repo.saveWithOptimisticLock(group, expectedVersion, {
      aggregateType: 'CLASSROOM_GROUP',
      aggregateId: group.classroomGroupId,
      eventType: 'ClassroomSeatReleased',
      actorId: input.enrollmentId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
      details: {
        enrollmentId: input.enrollmentId,
        enrolledCount: group.enrolledCount,
      },
    });

    return {
      classroomGroupId: saved.classroomGroupId,
      enrolledCount: saved.enrolledCount,
      availableSeats: saved.availableSeats,
      classroomVersion: saved.version,
    };
  }

  async getTermMinimumRequirements(
    input: GetTermMinimumRequirementsInput,
  ): Promise<TermMinimumRequirementsOutput> {
    const [course, group] = await Promise.all([
      this.courseRepository.findById(input.courseId),
      this.classroomGroupRepository.findById(input.classroomGroupId),
    ]);
    if (!course) throw AcademicCatalogDomainError.courseNotFound(input.courseId);
    if (!group) throw AcademicCatalogDomainError.classroomNotFound(input.classroomGroupId);
    if (group.courseId !== input.courseId) {
      throw AcademicCatalogDomainError.courseOrClassroomInvalid(
        `Classroom group ${input.classroomGroupId} does not belong to course ${input.courseId}.`,
      );
    }

    const subjects = course.subjects.filter((subject) => subject.sortKey === input.sortKey);
    const creditsBySubjectId = Object.fromEntries(
      subjects
        .filter((subject) => subject.credits !== null && subject.credits !== undefined)
        .map((subject) => [subject.subjectId, subject.credits!]),
    );
    return {
      minSubjects: group.minSubjectsPerTerm ?? course.minSubjectsPerTerm ?? null,
      minCredits: group.minCreditsPerTerm ?? course.minCreditsPerTerm ?? null,
      creditsBySubjectId,
    };
  }

  async getClassroomSeatState(
    input: GetClassroomSeatStateInput,
  ): Promise<GetClassroomSeatStateOutput> {
    const group = await this.classroomGroupRepository.findById(input.classroomGroupId);
    if (!group) {
      return {
        classroomStatus: null,
        classroomVersion: null,
        availableSeats: null,
      };
    }
    return {
      classroomStatus: group.status,
      classroomVersion: group.version,
      availableSeats: group.availableSeats,
    };
  }

  async validateClassroomAndSubjectForLesson(
    input: ValidateClassroomAndSubjectForLessonInput,
  ): Promise<ValidateClassroomAndSubjectForLessonOutput> {
    const reasons: string[] = [];
    const group = await this.classroomGroupRepository.findById(input.classroomGroupId);

    if (!group) {
      return {
        isValid: false,
        classroomStatus: null,
        isTeacherAssigned: false,
        assignedTeacherId: null,
        reasons: [`Classroom group ${input.classroomGroupId} not found`],
      };
    }

    if (group.status !== 'OPEN' && group.status !== 'IN_PROGRESS') {
      reasons.push(`Classroom group ${input.classroomGroupId} is not OPEN or IN_PROGRESS`);
    }

    const offering = group.offerings.find((item) => item.subjectId === input.subjectId);
    if (!offering) {
      reasons.push(
        `Subject ${input.subjectId} is not offered in classroom group ${input.classroomGroupId}`,
      );
      return {
        isValid: false,
        classroomStatus: group.status,
        isTeacherAssigned: false,
        assignedTeacherId: null,
        reasons,
      };
    }

    const isTeacherAssigned =
      input.teacherId === undefined || input.teacherId === null
        ? true
        : offering.teacherId === input.teacherId;

    if (!isTeacherAssigned) {
      reasons.push(
        `Teacher ${input.teacherId} is not assigned to subject ${input.subjectId} in classroom group ${input.classroomGroupId}`,
      );
    }

    return {
      isValid: reasons.length === 0,
      classroomStatus: group.status,
      isTeacherAssigned,
      assignedTeacherId: offering.teacherId,
      reasons,
    };
  }

  async getLessonDisplayLabels(
    input: GetLessonDisplayLabelsInput,
  ): Promise<GetLessonDisplayLabelsOutput> {
    const selections = [...new Map(
      input.selections.map((selection) => [
        `${selection.classroomGroupId.toLowerCase()}:${selection.subjectId.toLowerCase()}`,
        selection,
      ]),
    ).values()];
    const groups = await Promise.all(
      [...new Set(selections.map((selection) => selection.classroomGroupId))]
        .map(async (classroomGroupId) => [
          classroomGroupId,
          await this.classroomGroupRepository.findById(classroomGroupId),
        ] as const),
    );
    const groupsById = new Map(groups.map(([id, group]) => [id.toLowerCase(), group]));
    const courseIds = [...new Set(groups.flatMap(([, group]) => group ? [group.courseId] : []))];
    const courses = await Promise.all(
      courseIds.map(async (courseId) => [courseId, await this.courseRepository.findById(courseId)] as const),
    );
    const coursesById = new Map(courses.map(([id, course]) => [id.toLowerCase(), course]));

    return {
      labels: selections.map((selection) => {
        const group = groupsById.get(selection.classroomGroupId.toLowerCase());
        const course = group ? coursesById.get(group.courseId.toLowerCase()) : null;
        const subject = course?.subjects.find(
          (item) => item.subjectId.toLowerCase() === selection.subjectId.toLowerCase(),
        );
        return {
          ...selection,
          courseName: course?.name ?? null,
          subjectName: subject?.name ?? null,
          academicTerm: group?.academicTerm ?? null,
          sortKey: group?.sortKey ?? null,
        };
      }),
    };
  }

  async getAttendanceMinimumThreshold(
    _input: GetAttendanceMinimumThresholdInput,
  ): Promise<AttendanceMinimumThresholdOutput> {
    return {
      minimumAttendancePercentage: DEFAULT_MIN_ATTENDANCE_PERCENTAGE,
      sourceScope: 'DEFAULT',
      notes: null,
    };
  }

  async validateTeacherScope(
    input: ValidateTeacherScopeInput,
  ): Promise<ValidateTeacherScopeOutput> {
    const page = await this.classroomGroupRepository.findPage({
      page: 1,
      limit: 100,
      teacherId: input.teacherId,
    });

    const allowedGroupSet = new Set<string>();
    const allowedSubjectSet = new Set<string>();

    for (const group of page.items) {
      for (const offering of group.offerings) {
        if (offering.teacherId === input.teacherId) {
          allowedGroupSet.add(group.classroomGroupId);
          allowedSubjectSet.add(offering.subjectId);
        }
      }
    }

    const allowedClassroomGroupIds = Array.from(allowedGroupSet);
    const allowedSubjectIds = Array.from(allowedSubjectSet);

    const requestedGroups = [
      ...(input.classroomGroupId ? [input.classroomGroupId] : []),
      ...(input.classroomGroupIds ?? []),
    ];
    const requestedSubjects = [
      ...(input.subjectId ? [input.subjectId] : []),
      ...(input.subjectIds ?? []),
    ];

    const unauthorizedGroup = requestedGroups.find((id) => !allowedGroupSet.has(id));
    if (unauthorizedGroup) {
      return {
        isAuthorized: false,
        allowedClassroomGroupIds,
        allowedSubjectIds,
        reason: `Teacher ${input.teacherId} is not assigned to classroom group ${unauthorizedGroup}`,
      };
    }

    const unauthorizedSubject = requestedSubjects.find((id) => !allowedSubjectSet.has(id));
    if (unauthorizedSubject) {
      return {
        isAuthorized: false,
        allowedClassroomGroupIds,
        allowedSubjectIds,
        reason: `Teacher ${input.teacherId} is not assigned to subject ${unauthorizedSubject}`,
      };
    }

    return {
      isAuthorized: true,
      allowedClassroomGroupIds,
      allowedSubjectIds,
      reason: null,
    };
  }

  async getClassroomOccupancyForReport(
    input: GetClassroomOccupancyForReportInput,
  ): Promise<GetClassroomOccupancyForReportOutput> {
    const page = await this.classroomGroupRepository.findPage({
      page: 1,
      limit: 100,
      ...(input.courseId ? { courseId: input.courseId } : {}),
      ...(input.academicTerm ? { academicTerm: input.academicTerm } : {}),
    });

    const statusFilter = input.statuses ? new Set<ClassroomGroupStatus>(input.statuses) : null;
    const filtered = page.items
      .filter((group) => (statusFilter ? statusFilter.has(group.status) : true))
      .map((group) => group.toSnapshot())
      .sort(compareOccupancyOrder);

    const totalCount = filtered.length;
    const sliced = filtered.slice(input.offset, input.offset + input.limit);

    return {
      classroomGroups: sliced,
      totalCount,
    };
  }
}

function savedEnrolledCount(group: ClassroomGroup): number {
  return group.enrolledCount;
}

function compareOccupancyOrder(a: ClassroomGroupProps, b: ClassroomGroupProps): number {
  const termCmp = a.academicTerm.localeCompare(b.academicTerm);
  if (termCmp !== 0) return termCmp;
  if (a.sortKey !== b.sortKey) return a.sortKey - b.sortKey;
  return a.classroomGroupId.localeCompare(b.classroomGroupId);
}

export { withTransaction };