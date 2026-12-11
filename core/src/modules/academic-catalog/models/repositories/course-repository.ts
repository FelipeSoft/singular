import type { TransactionContext } from '../../../../shared/transaction-context';
import type { Course, CourseStatus } from '../domain/course';

export type CatalogAuditAggregateType = 'COURSE' | 'CLASSROOM_GROUP';

export const AcademicCatalogAuditEventType = {
  COURSE_CREATED: 'COURSE_CREATED',
  COURSE_UPDATED: 'COURSE_UPDATED',
  COURSE_ACTIVATED: 'COURSE_ACTIVATED',
  COURSE_INACTIVATED: 'COURSE_INACTIVATED',
  COURSE_SUBJECT_ADDED: 'COURSE_SUBJECT_ADDED',
  COURSE_SUBJECT_REMOVED: 'COURSE_SUBJECT_REMOVED',
  COURSE_SUBJECT_PREREQUISITES_UPDATED: 'COURSE_SUBJECT_PREREQUISITES_UPDATED',
  CLASSROOM_GROUP_CREATED: 'CLASSROOM_GROUP_CREATED',
  CLASSROOM_TEACHER_ASSIGNED: 'CLASSROOM_TEACHER_ASSIGNED',
  CLASSROOM_SUBJECT_OFFERED: 'CLASSROOM_SUBJECT_OFFERED',
  CLASSROOM_CLASSES_STARTED: 'CLASSROOM_CLASSES_STARTED',
  CLASSROOM_GROUP_CLOSED: 'CLASSROOM_GROUP_CLOSED',
  CLASSROOM_GROUP_CANCELLED: 'CLASSROOM_GROUP_CANCELLED',
  CLASSROOM_SEAT_RESERVED: 'CLASSROOM_SEAT_RESERVED',
  CLASSROOM_SEAT_RELEASED: 'CLASSROOM_SEAT_RELEASED',
} as const;

export interface AcademicCatalogAuditMetadata {
  aggregateType: CatalogAuditAggregateType;
  aggregateId: string;
  eventType: string;
  previousStatus?: string | null;
  newStatus?: string | null;
  actorId: string;
  correlationId: string;
  idempotencyKey: string;
  details?: Record<string, unknown>;
}

export interface CoursePageCriteria {
  page: number;
  limit: number;
  status?: CourseStatus;
  search?: string;
}

export interface CoursePage {
  items: Course[];
  total: number;
}

export interface CourseRepository {
  findById(courseId: string): Promise<Course | null>;
  findByIdempotencyKey(idempotencyKey: string): Promise<Course | null>;
  findActiveByName(name: string, excludeCourseId?: string): Promise<Course | null>;
  findPage(criteria: CoursePageCriteria): Promise<CoursePage>;
  create(
    course: Course,
    idempotencyKey: string,
    auditMetadata: AcademicCatalogAuditMetadata,
  ): Promise<Course>;
  save(course: Course, auditMetadata?: AcademicCatalogAuditMetadata): Promise<void>;
  withTransaction(transaction: TransactionContext): CourseRepository;
}