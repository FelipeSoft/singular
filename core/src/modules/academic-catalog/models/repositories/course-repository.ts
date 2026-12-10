import type { TransactionContext } from '../../../../shared/transaction-context';
import type { Course } from '../domain/course';

export type CatalogAuditAggregateType = 'COURSE' | 'CLASSROOM_GROUP';

export interface AcademicCatalogAuditMetadata {
  aggregateType: CatalogAuditAggregateType;
  aggregateId: string;
  eventType: string;
  actorId: string;
  correlationId: string;
  idempotencyKey: string;
  details?: Record<string, unknown>;
}

export interface CourseRepository {
  findById(courseId: string): Promise<Course | null>;
  findByIdempotencyKey(idempotencyKey: string): Promise<Course | null>;
  findActiveByName(name: string, excludeCourseId?: string): Promise<Course | null>;
  create(
    course: Course,
    idempotencyKey: string,
    auditMetadata: AcademicCatalogAuditMetadata,
  ): Promise<Course>;
  save(course: Course, auditMetadata?: AcademicCatalogAuditMetadata): Promise<void>;
  withTransaction(transaction: TransactionContext): CourseRepository;
}