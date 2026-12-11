import type { TransactionContext } from '../../../../shared/transaction-context';
import { AcademicCatalogDomainError } from '../domain/academic-catalog-domain-error';
import type { SubjectProps } from '../domain/subject';
import {
  AcademicCatalogAuditEventType,
  type CourseRepository,
} from '../repositories/course-repository';

export interface AddCourseSubjectServiceInput {
  idempotencyKey: string;
  courseId: string;
  name: string;
  workloadHours: number;
  credits?: number | null;
  sortKey: number;
  prerequisiteSubjectIds?: string[];
  actorUserId: string;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface CourseMatrixOutput {
  courseId: string;
  totalWorkloadHours: number;
  subjects: SubjectProps[];
}

export interface AddCourseSubjectUseCase {
  execute(input: AddCourseSubjectServiceInput): Promise<CourseMatrixOutput>;
}

export class AddCourseSubjectService implements AddCourseSubjectUseCase {
  constructor(private readonly courseRepository: CourseRepository) {}

  async execute(input: AddCourseSubjectServiceInput): Promise<CourseMatrixOutput> {
    const repo = input.transaction
      ? this.courseRepository.withTransaction(input.transaction)
      : this.courseRepository;

    const course = await repo.findById(input.courseId);
    if (!course) {
      throw AcademicCatalogDomainError.courseNotFound(input.courseId);
    }

    const previousStatus = course.status;
    course.addSubject({
      name: input.name.trim(),
      workloadHours: input.workloadHours,
      credits: input.credits ?? null,
      sortKey: input.sortKey,
      prerequisiteSubjectIds: input.prerequisiteSubjectIds ?? [],
    });

    await repo.save(course, {
      aggregateType: 'COURSE',
      aggregateId: course.courseId,
      eventType: AcademicCatalogAuditEventType.COURSE_SUBJECT_ADDED,
      previousStatus,
      newStatus: course.status,
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
      details: {
        name: input.name.trim(),
        workloadHours: input.workloadHours,
        credits: input.credits ?? null,
        sortKey: input.sortKey,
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