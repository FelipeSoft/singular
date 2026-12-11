import type { TransactionContext } from '../../../../shared/transaction-context';
import type { AcademicCatalogQueryFacade } from '../../facades/academic-catalog-query-facade';
import { AcademicCatalogDomainError } from '../domain/academic-catalog-domain-error';
import {
  AcademicCatalogAuditEventType,
  type CourseRepository,
} from '../repositories/course-repository';

export interface UpdateCourseDetailsServiceInput {
  idempotencyKey: string;
  courseId: string;
  name: string;
  description?: string | null;
  actorUserId: string;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface UpdateCourseDetailsOutput {
  courseId: string;
  updatedAt: Date;
}

export interface UpdateCourseDetailsUseCase {
  execute(input: UpdateCourseDetailsServiceInput): Promise<UpdateCourseDetailsOutput>;
}

export class UpdateCourseDetailsService implements UpdateCourseDetailsUseCase {
  constructor(
    private readonly courseRepository: CourseRepository,
    private readonly academicCatalogQueryFacade: AcademicCatalogQueryFacade,
  ) {}

  async execute(input: UpdateCourseDetailsServiceInput): Promise<UpdateCourseDetailsOutput> {
    const repo = input.transaction
      ? this.courseRepository.withTransaction(input.transaction)
      : this.courseRepository;

    const course = await repo.findById(input.courseId);
    if (!course) {
      throw AcademicCatalogDomainError.courseNotFound(input.courseId);
    }

    const normalizedName = input.name.trim();
    const availability = await this.academicCatalogQueryFacade.checkCourseNameAvailability({
      name: normalizedName,
      excludeCourseId: course.courseId,
      correlationId: input.correlationId,
    });
    if (!availability.isAvailable) {
      throw AcademicCatalogDomainError.duplicateCourseName(normalizedName);
    }

    const previousStatus = course.status;
    course.updateDetails(normalizedName, input.description ?? null);

    await repo.save(course, {
      aggregateType: 'COURSE',
      aggregateId: course.courseId,
      eventType: AcademicCatalogAuditEventType.COURSE_UPDATED,
      previousStatus,
      newStatus: course.status,
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
      details: { name: course.name },
    });

    return {
      courseId: course.courseId,
      updatedAt: course.updatedAt,
    };
  }
}