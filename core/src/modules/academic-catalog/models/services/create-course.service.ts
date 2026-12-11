import type { TransactionContext } from '../../../../shared/transaction-context';
import type { AcademicCatalogQueryFacade } from '../../facades/academic-catalog-query-facade';
import { AcademicCatalogDomainError } from '../domain/academic-catalog-domain-error';
import { Course, type CourseStatus } from '../domain/course';
import {
  AcademicCatalogAuditEventType,
  type CourseRepository,
} from '../repositories/course-repository';

export interface CreateCourseServiceInput {
  idempotencyKey: string;
  name: string;
  description?: string | null;
  actorUserId: string;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface CreateCourseOutput {
  courseId: string;
  name: string;
  description: string | null;
  totalWorkloadHours: number;
  status: CourseStatus;
  subjects: ReturnType<Course['toSnapshot']>['subjects'];
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateCourseUseCase {
  execute(input: CreateCourseServiceInput): Promise<CreateCourseOutput>;
}

const toOutput = (course: Course): CreateCourseOutput => {
  const snap = course.toSnapshot();
  return {
    courseId: snap.courseId,
    name: snap.name,
    description: snap.description,
    totalWorkloadHours: course.totalWorkloadHours,
    status: snap.status,
    subjects: snap.subjects,
    createdAt: snap.createdAt,
    updatedAt: snap.updatedAt,
  };
};

export class CreateCourseService implements CreateCourseUseCase {
  constructor(
    private readonly courseRepository: CourseRepository,
    private readonly academicCatalogQueryFacade: AcademicCatalogQueryFacade,
  ) {}

  async execute(input: CreateCourseServiceInput): Promise<CreateCourseOutput> {
    const normalizedName = input.name.trim();
    const normalizedDescription = input.description ?? null;

    const original = await this.findReplay(input, normalizedName, normalizedDescription);
    if (original) return original;

    const availability = await this.academicCatalogQueryFacade.checkCourseNameAvailability({
      name: normalizedName,
      correlationId: input.correlationId,
    });
    if (!availability.isAvailable) {
      const raced = await this.findReplay(input, normalizedName, normalizedDescription);
      if (raced) return raced;
      throw AcademicCatalogDomainError.duplicateCourseName(normalizedName);
    }

    const course = Course.create({
      name: normalizedName,
      description: normalizedDescription,
    });

    const repo = input.transaction
      ? this.courseRepository.withTransaction(input.transaction)
      : this.courseRepository;

    const persisted = await repo.create(course, input.idempotencyKey, {
      aggregateType: 'COURSE',
      aggregateId: course.courseId,
      eventType: AcademicCatalogAuditEventType.COURSE_CREATED,
      previousStatus: null,
      newStatus: course.status,
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
      details: { name: course.name },
    });

    return toOutput(persisted);
  }

  private async findReplay(
    input: CreateCourseServiceInput,
    normalizedName: string,
    normalizedDescription: string | null,
  ): Promise<CreateCourseOutput | null> {
    const existing = await this.academicCatalogQueryFacade.findCourseByIdempotencyKey({
      idempotencyKey: input.idempotencyKey,
      correlationId: input.correlationId,
    });
    if (!existing) return null;

    if (
      existing.name !== normalizedName ||
      (existing.description ?? null) !== normalizedDescription
    ) {
      throw AcademicCatalogDomainError.idempotencyKeyConflict(input.idempotencyKey);
    }

    return toOutput(Course.with(existing));
  }
}