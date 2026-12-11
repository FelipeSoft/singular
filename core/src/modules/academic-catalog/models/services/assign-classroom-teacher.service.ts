import type { TransactionContext } from '../../../../shared/transaction-context';
import type { PeopleManagementTeacherValidation } from '../../../people-management/facades/teacher-validation-contract';
import type { AcademicCatalogQueryFacade } from '../../facades/academic-catalog-query-facade';
import { AcademicCatalogDomainError } from '../domain/academic-catalog-domain-error';
import type { ClassroomOfferingsOutput } from './offer-classroom-subject.service';
import {
  AcademicCatalogAuditEventType,
  type ClassroomGroupRepository,
} from '../repositories/classroom-group-repository';

export interface AssignClassroomTeacherServiceInput {
  idempotencyKey: string;
  classroomGroupId: string;
  subjectId: string;
  teacherId: string;
  actorUserId: string;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface AssignClassroomTeacherUseCase {
  execute(input: AssignClassroomTeacherServiceInput): Promise<ClassroomOfferingsOutput>;
}

export type { ClassroomOfferingsOutput } from './offer-classroom-subject.service';

export class AssignClassroomTeacherService implements AssignClassroomTeacherUseCase {
  constructor(
    private readonly classroomGroupRepository: ClassroomGroupRepository,
    private readonly academicCatalogQueryFacade: AcademicCatalogQueryFacade,
    private readonly peopleManagementFacade: PeopleManagementTeacherValidation,
  ) {}

  async execute(input: AssignClassroomTeacherServiceInput): Promise<ClassroomOfferingsOutput> {
    const repo = input.transaction
      ? this.classroomGroupRepository.withTransaction(input.transaction)
      : this.classroomGroupRepository;

    const group = await repo.findById(input.classroomGroupId);
    if (!group) {
      throw AcademicCatalogDomainError.classroomNotFound(input.classroomGroupId);
    }

    if (group.status !== 'OPEN' && group.status !== 'IN_PROGRESS') {
      throw AcademicCatalogDomainError.courseOrClassroomInvalid(
        `Classroom group ${input.classroomGroupId} is in status ${group.status} and cannot assign teacher`,
      );
    }

    const existingOffering = group.offerings.find((item) => item.subjectId === input.subjectId);
    if (!existingOffering) {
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

    const conflicts = await this.academicCatalogQueryFacade.findScheduleConflicts({
      classroomGroupId: group.classroomGroupId,
      academicTerm: group.academicTerm,
      scheduleSlot: existingOffering.scheduleSlot,
      teacherId: input.teacherId,
      excludeSubjectId: input.subjectId,
      correlationId: input.correlationId,
    });

    if (conflicts.teacherConflictClassroomGroupIds.length > 0) {
      throw AcademicCatalogDomainError.scheduleSlotConflict(
        group.classroomGroupId,
        existingOffering.scheduleSlot,
      );
    }

    const previousStatus = group.status;
    group.assignTeacher(input.subjectId, input.teacherId);

    await repo.save(group, {
      aggregateType: 'CLASSROOM_GROUP',
      aggregateId: group.classroomGroupId,
      eventType: AcademicCatalogAuditEventType.CLASSROOM_TEACHER_ASSIGNED,
      previousStatus,
      newStatus: group.status,
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
      details: {
        subjectId: input.subjectId,
        teacherId: input.teacherId,
      },
    });

    const snap = group.toSnapshot();
    return {
      classroomGroupId: snap.classroomGroupId,
      offerings: snap.offerings,
    };
  }
}