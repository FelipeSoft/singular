import type { TransactionContext } from '../../../../shared/transaction-context';
import { AcademicCatalogDomainError } from '../domain/academic-catalog-domain-error';
import type { ClassroomGroupStatus } from '../domain/classroom-group';
import {
  AcademicCatalogAuditEventType,
  type ClassroomGroupRepository,
} from '../repositories/classroom-group-repository';

export interface ReserveClassroomSeatServiceInput {
  idempotencyKey: string;
  classroomGroupId: string;
  actorUserId: string;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface ClassroomSeatOutput {
  classroomGroupId: string;
  enrolledCount: number;
  maxCapacity: number;
  status: ClassroomGroupStatus;
  version: number;
}

export interface ReserveClassroomSeatUseCase {
  execute(input: ReserveClassroomSeatServiceInput): Promise<ClassroomSeatOutput>;
}

export class ReserveClassroomSeatService implements ReserveClassroomSeatUseCase {
  constructor(private readonly classroomGroupRepository: ClassroomGroupRepository) {}

  async execute(input: ReserveClassroomSeatServiceInput): Promise<ClassroomSeatOutput> {
    const repo = input.transaction
      ? this.classroomGroupRepository.withTransaction(input.transaction)
      : this.classroomGroupRepository;

    const group = await repo.findById(input.classroomGroupId);
    if (!group) {
      throw AcademicCatalogDomainError.classroomNotFound(input.classroomGroupId);
    }

    const previousStatus = group.status;
    group.reserveSeat();

    await repo.save(group, {
      aggregateType: 'CLASSROOM_GROUP',
      aggregateId: group.classroomGroupId,
      eventType: AcademicCatalogAuditEventType.CLASSROOM_SEAT_RESERVED,
      previousStatus,
      newStatus: group.status,
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
      details: {
        enrolledCount: group.enrolledCount,
        maxCapacity: group.maxCapacity,
      },
    });

    return {
      classroomGroupId: group.classroomGroupId,
      enrolledCount: group.enrolledCount,
      maxCapacity: group.maxCapacity,
      status: group.status,
      version: group.version,
    };
  }
}