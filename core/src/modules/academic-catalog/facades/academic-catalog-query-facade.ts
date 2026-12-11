import {
  doScheduleSlotsOverlap,
  type ClassroomGroupProps,
} from '../models/domain/classroom-group';
import type { CourseProps } from '../models/domain/course';
import type { ClassroomGroupRepository } from '../models/repositories/classroom-group-repository';
import type { CourseRepository } from '../models/repositories/course-repository';

export interface FindCatalogItemByIdempotencyKeyInput {
  idempotencyKey: string;
  correlationId: string;
}

export interface CheckCourseNameAvailabilityInput {
  name: string;
  excludeCourseId?: string | null;
  correlationId: string;
}

export interface CheckCourseNameAvailabilityOutput {
  isAvailable: boolean;
  existingCourseId: string | null;
}

export interface FindCourseByIdInput {
  courseId: string;
  correlationId: string;
}

export interface FindClassroomGroupByIdInput {
  classroomGroupId: string;
  correlationId: string;
}

export interface FindCatalogScheduleConflictsInput {
  classroomGroupId: string;
  academicTerm: string;
  scheduleSlot: string;
  teacherId?: string | null;
  excludeSubjectId?: string | null;
  correlationId: string;
}

export interface FindCatalogScheduleConflictsOutput {
  hasClassroomSlotConflict: boolean;
  teacherConflictClassroomGroupIds: string[];
}

/**
 * Facade interna de leitura do contexto Academic Catalog (spec §4.6.32).
 */
export class AcademicCatalogQueryFacade {
  constructor(
    private readonly courseRepository: CourseRepository,
    private readonly classroomGroupRepository: ClassroomGroupRepository,
  ) {}

  async findCourseByIdempotencyKey(
    input: FindCatalogItemByIdempotencyKeyInput,
  ): Promise<CourseProps | null> {
    const course = await this.courseRepository.findByIdempotencyKey(input.idempotencyKey);
    return course ? course.toSnapshot() : null;
  }

  async findClassroomGroupByIdempotencyKey(
    input: FindCatalogItemByIdempotencyKeyInput,
  ): Promise<ClassroomGroupProps | null> {
    const group = await this.classroomGroupRepository.findByIdempotencyKey(input.idempotencyKey);
    return group ? group.toSnapshot() : null;
  }

  async checkCourseNameAvailability(
    input: CheckCourseNameAvailabilityInput,
  ): Promise<CheckCourseNameAvailabilityOutput> {
    const existing = await this.courseRepository.findActiveByName(
      input.name,
      input.excludeCourseId ?? undefined,
    );
    if (!existing) {
      return { isAvailable: true, existingCourseId: null };
    }
    return { isAvailable: false, existingCourseId: existing.courseId };
  }

  async findCourseById(input: FindCourseByIdInput): Promise<CourseProps | null> {
    const course = await this.courseRepository.findById(input.courseId);
    return course ? course.toSnapshot() : null;
  }

  async findClassroomGroupById(
    input: FindClassroomGroupByIdInput,
  ): Promise<ClassroomGroupProps | null> {
    const group = await this.classroomGroupRepository.findById(input.classroomGroupId);
    return group ? group.toSnapshot() : null;
  }

  async findScheduleConflicts(
    input: FindCatalogScheduleConflictsInput,
  ): Promise<FindCatalogScheduleConflictsOutput> {
    const group = await this.classroomGroupRepository.findById(input.classroomGroupId);
    let hasClassroomSlotConflict = false;

    if (group) {
      hasClassroomSlotConflict = group.offerings.some(
        (offering) =>
          offering.subjectId !== input.excludeSubjectId &&
          doScheduleSlotsOverlap(offering.scheduleSlot, input.scheduleSlot),
      );
    }

    let teacherConflictClassroomGroupIds: string[] = [];
    if (input.teacherId) {
      const conflictingGroups = await this.classroomGroupRepository.findTeacherScheduleConflicts(
        input.teacherId,
        input.academicTerm,
        input.scheduleSlot,
        input.classroomGroupId,
      );
      teacherConflictClassroomGroupIds = conflictingGroups.map((g) => g.classroomGroupId);
    }

    return {
      hasClassroomSlotConflict,
      teacherConflictClassroomGroupIds,
    };
  }
}