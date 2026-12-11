import type { TransactionContext } from '../../../../shared/transaction-context';
import { AcademicCatalogDomainError } from '../domain/academic-catalog-domain-error';
import type { CourseMatrixOutput } from './add-course-subject.service';
import {
  AcademicCatalogAuditEventType,
  type CourseRepository,
} from '../repositories/course-repository';

export interface UpdateCourseSubjectPrerequisitesServiceInput {
  idempotencyKey: string;
  courseId: string;
  subjectId: string;
  prerequisiteSubjectIds: string[];
  actorUserId: string;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface UpdateCourseSubjectPrerequisitesUseCase {
  execute(input: UpdateCourseSubjectPrerequisitesServiceInput): Promise<CourseMatrixOutput>;
}

export type { CourseMatrixOutput } from './add-course-subject.service';

export class UpdateCourseSubjectPrerequisitesService
  implements UpdateCourseSubjectPrerequisitesUseCase
{
  constructor(private readonly courseRepository: CourseRepository) {}

  async execute(
    input: UpdateCourseSubjectPrerequisitesServiceInput,
  ): Promise<CourseMatrixOutput> {
    const repo = input.transaction
      ? this.courseRepository.withTransaction(input.transaction)
      : this.courseRepository;

    const course = await repo.findById(input.courseId);
    if (!course) {
      throw AcademicCatalogDomainError.courseNotFound(input.courseId);
    }

    const previousStatus = course.status;
    course.updateSubjectPrerequisites(input.subjectId, input.prerequisiteSubjectIds);

    await repo.save(course, {
      aggregateType: 'COURSE',
      aggregateId: course.courseId,
      eventType: AcademicCatalogAuditEventType.COURSE_SUBJECT_PREREQUISITES_UPDATED,
      previousStatus,
      newStatus: course.status,
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
      details: {
        subjectId: input.subjectId,
        prerequisiteSubjectIds: input.prerequisiteSubjectIds,
      },
    });

    const snap = course.toSnapshot();
    return {
      courseId: snap.courseId,
      totalWorkloadHours: course.totalWorkloadHours,
      subjects: snap.subjects,
    };
  }
}