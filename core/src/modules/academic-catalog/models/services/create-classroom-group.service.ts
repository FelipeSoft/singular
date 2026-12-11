import type { TransactionContext } from '../../../../shared/transaction-context';
import type { AcademicCatalogQueryFacade } from '../../facades/academic-catalog-query-facade';
import { AcademicCatalogDomainError } from '../domain/academic-catalog-domain-error';
import {
  ClassroomGroup,
  type ClassroomGroupProps,
  type ClassroomGroupStatus,
} from '../domain/classroom-group';
import {
  AcademicCatalogAuditEventType,
  type ClassroomGroupRepository,
} from '../repositories/classroom-group-repository';

export interface CreateClassroomGroupServiceInput {
  idempotencyKey: string;
  courseId: string;
  academicTerm: string;
  sortKey: number;
  maxCapacity: number;
  actorUserId: string;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface CreateClassroomGroupOutput {
  classroomGroupId: string;
  courseId: string;
  academicTerm: string;
  sortKey: number;
  maxCapacity: number;
  enrolledCount: number;
  status: ClassroomGroupStatus;
  version: number;
  offerings: ClassroomGroupProps['offerings'];
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateClassroomGroupUseCase {
  execute(input: CreateClassroomGroupServiceInput): Promise<CreateClassroomGroupOutput>;
}

const toOutput = (group: ClassroomGroup): CreateClassroomGroupOutput => {
  const snap = group.toSnapshot();
  return {
    classroomGroupId: snap.classroomGroupId,
    courseId: snap.courseId,
    academicTerm: snap.academicTerm,
    sortKey: snap.sortKey,
    maxCapacity: snap.maxCapacity,
    enrolledCount: snap.enrolledCount,
    status: snap.status,
    version: snap.version,
    offerings: snap.offerings,
    createdAt: snap.createdAt,
    updatedAt: snap.updatedAt,
  };
};

export class CreateClassroomGroupService implements CreateClassroomGroupUseCase {
  constructor(
    private readonly classroomGroupRepository: ClassroomGroupRepository,
    private readonly academicCatalogQueryFacade: AcademicCatalogQueryFacade,
  ) {}

  async execute(input: CreateClassroomGroupServiceInput): Promise<CreateClassroomGroupOutput> {
    const normalizedTerm = input.academicTerm.trim();

    const original = await this.findReplay(input, normalizedTerm);
    if (original) return original;

    const course = await this.academicCatalogQueryFacade.findCourseById({
      courseId: input.courseId,
      correlationId: input.correlationId,
    });
    if (!course) {
      throw AcademicCatalogDomainError.courseNotFound(input.courseId);
    }
    if (course.status !== 'ACTIVE') {
      throw AcademicCatalogDomainError.courseOrClassroomInvalid(
        `Course ${input.courseId} is not ACTIVE`,
      );
    }

    const group = ClassroomGroup.create({
      courseId: input.courseId,
      academicTerm: normalizedTerm,
      sortKey: input.sortKey,
      maxCapacity: input.maxCapacity,
    });

    const repo = input.transaction
      ? this.classroomGroupRepository.withTransaction(input.transaction)
      : this.classroomGroupRepository;

    const persisted = await repo.create(group, input.idempotencyKey, {
      aggregateType: 'CLASSROOM_GROUP',
      aggregateId: group.classroomGroupId,
      eventType: AcademicCatalogAuditEventType.CLASSROOM_GROUP_CREATED,
      previousStatus: null,
      newStatus: group.status,
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
      details: {
        courseId: group.courseId,
        academicTerm: group.academicTerm,
        sortKey: group.sortKey,
        maxCapacity: group.maxCapacity,
      },
    });

    return toOutput(persisted);
  }

  private async findReplay(
    input: CreateClassroomGroupServiceInput,
    normalizedTerm: string,
  ): Promise<CreateClassroomGroupOutput | null> {
    const existing = await this.academicCatalogQueryFacade.findClassroomGroupByIdempotencyKey({
      idempotencyKey: input.idempotencyKey,
      correlationId: input.correlationId,
    });
    if (!existing) return null;

    if (
      existing.courseId !== input.courseId ||
      existing.academicTerm !== normalizedTerm ||
      existing.sortKey !== input.sortKey ||
      existing.maxCapacity !== input.maxCapacity
    ) {
      throw AcademicCatalogDomainError.idempotencyKeyConflict(input.idempotencyKey);
    }

    return toOutput(ClassroomGroup.with(existing));
  }
}