import type { TransactionContext } from '../../../../shared/transaction-context';
import type { ClassroomGroup, ClassroomGroupStatus } from '../domain/classroom-group';
import type { AcademicCatalogAuditMetadata } from './course-repository';
export { AcademicCatalogAuditEventType } from './course-repository';

export interface ClassroomGroupPageCriteria {
  page: number;
  limit: number;
  courseId?: string;
  academicTerm?: string;
  status?: ClassroomGroupStatus;
  teacherId?: string;
}

export interface ClassroomGroupPage {
  items: ClassroomGroup[];
  total: number;
}

export interface ClassroomGroupRepository {
  findById(classroomGroupId: string): Promise<ClassroomGroup | null>;
  findByIdempotencyKey(idempotencyKey: string): Promise<ClassroomGroup | null>;
  findTeacherScheduleConflicts(
    teacherId: string,
    academicTerm: string,
    scheduleSlot: string,
    excludeClassroomGroupId?: string,
  ): Promise<ClassroomGroup[]>;
  findPage(criteria: ClassroomGroupPageCriteria): Promise<ClassroomGroupPage>;
  create(
    classroomGroup: ClassroomGroup,
    idempotencyKey: string,
    auditMetadata: AcademicCatalogAuditMetadata,
  ): Promise<ClassroomGroup>;
  save(
    classroomGroup: ClassroomGroup,
    auditMetadata?: AcademicCatalogAuditMetadata,
  ): Promise<void>;
  saveWithOptimisticLock(
    classroomGroup: ClassroomGroup,
    expectedVersion: number,
    auditMetadata?: AcademicCatalogAuditMetadata,
  ): Promise<ClassroomGroup>;
  withTransaction(transaction: TransactionContext): ClassroomGroupRepository;
}