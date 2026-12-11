import type { TransactionContext } from '../../../../shared/transaction-context';
import { AcademicCatalogDomainError } from '../domain/academic-catalog-domain-error';
import type { CourseStatus } from '../domain/course';
import {
  AcademicCatalogAuditEventType,
  type CourseRepository,
} from '../repositories/course-repository';
import type { CourseStatusOutput } from './activate-course.service';

export interface InactivateCourseServiceInput {
  idempotencyKey: string;
  courseId: string;
  actorUserId: string;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface InactivateCourseUseCase {
  execute(input: InactivateCourseServiceInput): Promise<CourseStatusOutput>;
}

export type { CourseStatusOutput } from './activate-course.service';

export class InactivateCourseService implements InactivateCourseUseCase {
  constructor(private readonly courseRepository: CourseRepository) {}

  async execute(input: InactivateCourseServiceInput): Promise<CourseStatusOutput> {
    const repo = input.transaction
      ? this.courseRepository.withTransaction(input.transaction)
      : this.courseRepository;

    const course = await repo.findById(input.courseId);
    if (!course) {
      throw AcademicCatalogDomainError.courseNotFound(input.courseId);
    }

    const previousStatus = course.status;
    course.inactivate();

    await repo.save(course, {
      aggregateType: 'COURSE',
      aggregateId: course.courseId,
      eventType: AcademicCatalogAuditEventType.COURSE_INACTIVATED,
      previousStatus,
      newStatus: course.status,
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
    });

    return {
      courseId: course.courseId,
      status: course.status,
      updatedAt: course.updatedAt,
    };
  }
}