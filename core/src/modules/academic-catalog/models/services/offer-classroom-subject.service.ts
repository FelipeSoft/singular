import type { TransactionContext } from '../../../../shared/transaction-context';
import type { PeopleManagementTeacherValidation } from '../../../people-management/facades/teacher-validation-contract';
import type { AcademicCatalogQueryFacade } from '../../facades/academic-catalog-query-facade';
import { AcademicCatalogDomainError } from '../domain/academic-catalog-domain-error';
import type { ClassroomSubjectOfferingProps } from '../domain/classroom-group';
import {
  AcademicCatalogAuditEventType,
  type ClassroomGroupRepository,
} from '../repositories/classroom-group-repository';
import type { CourseRepository } from '../repositories/course-repository';

export interface OfferClassroomSubjectServiceInput {
  idempotencyKey: string;
  classroomGroupId: string;
  subjectId: string;
  teacherId: string;
  scheduleSlot: string;
  actorUserId: string;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface ClassroomOfferingsOutput {
  classroomGroupId: string;
  offerings: ClassroomSubjectOfferingProps[];
}

export interface OfferClassroomSubjectUseCase {
  execute(input: OfferClassroomSubjectServiceInput): Promise<ClassroomOfferingsOutput>;
}

export class OfferClassroomSubjectService implements OfferClassroomSubjectUseCase {
  constructor(
    private readonly classroomGroupRepository: ClassroomGroupRepository,
    private readonly courseRepository: CourseRepository,
    private readonly academicCatalogQueryFacade: AcademicCatalogQueryFacade,
    private readonly peopleManagementFacade: PeopleManagementTeacherValidation,
  ) {}

  async execute(input: OfferClassroomSubjectServiceInput): Promise<ClassroomOfferingsOutput> {
    const repo = input.transaction
      ? this.classroomGroupRepository.withTransaction(input.transaction)
      : this.classroomGroupRepository;

    const group = await repo.findById(input.classroomGroupId);
    if (!group) {
      throw AcademicCatalogDomainError.classroomNotFound(input.classroomGroupId);
    }

    if (group.status !== 'OPEN' && group.status !== 'IN_PROGRESS') {
      throw AcademicCatalogDomainError.courseOrClassroomInvalid(
        `Classroom group ${input.classroomGroupId} is in status ${group.status} and cannot accept offerings`,
      );
    }

    const course = await this.courseRepository.findById(group.courseId);
    if (!course) {
      throw AcademicCatalogDomainError.courseNotFound(group.courseId);
    }

    const subjectInCourse = course.subjects.some((s) => s.subjectId === input.subjectId);
    if (!subjectInCourse) {
      throw AcademicCatalogDomainError.subjectNotFound(group.courseId, input.subjectId);
    }

    const teacherCheck = await this.peopleManagementFacade.validateTeacherForAssignment({
      teacherId: input.teacherId,
      correlationId: input.correlationId,
    });
    if (!teacherCheck.exists) {
      throw AcademicCatalogDomainError.classroomNotFound(input.teacherId);
    }
    if (!teacherCheck.isActive || !teacherCheck.isTeacher) {
      throw AcademicCatalogDomainError.courseOrClassroomInvalid(
        `Member ${input.teacherId} is not an ACTIVE TEACHER`,
      );
    }

    const normalizedSlot = input.scheduleSlot.trim();
    const conflicts = await this.academicCatalogQueryFacade.findScheduleConflicts({
      classroomGroupId: group.classroomGroupId,
      academicTerm: group.academicTerm,
      scheduleSlot: normalizedSlot,
      teacherId: input.teacherId,
      correlationId: input.correlationId,
    });

    if (conflicts.hasClassroomSlotConflict || conflicts.teacherConflictClassroomGroupIds.length > 0) {
      throw AcademicCatalogDomainError.scheduleSlotConflict(group.classroomGroupId, normalizedSlot);
    }

    const previousStatus = group.status;
    group.offerSubject(input.subjectId, input.teacherId, normalizedSlot);

    await repo.save(group, {
      aggregateType: 'CLASSROOM_GROUP',
      aggregateId: group.classroomGroupId,
      eventType: AcademicCatalogAuditEventType.CLASSROOM_SUBJECT_OFFERED,
      previousStatus,
      newStatus: group.status,
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
      details: {
        subjectId: input.subjectId,
        teacherId: input.teacherId,
        scheduleSlot: normalizedSlot,
      },
    });

    const snap = group.toSnapshot();
    return {
      classroomGroupId: snap.classroomGroupId,
      offerings: snap.offerings,
    };
  }
}