import type { TransactionContext } from '../../../../shared/transaction-context';
import { AcademicCatalogDomainError } from '../domain/academic-catalog-domain-error';
import type { ClassroomSeatOutput } from './reserve-classroom-seat.service';
import {
  AcademicCatalogAuditEventType,
  type ClassroomGroupRepository,
} from '../repositories/classroom-group-repository';

export interface ReleaseClassroomSeatServiceInput {
  idempotencyKey: string;
  classroomGroupId: string;
  actorUserId: string;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface ReleaseClassroomSeatUseCase {
  execute(input: ReleaseClassroomSeatServiceInput): Promise<ClassroomSeatOutput>;
}

export type { ClassroomSeatOutput } from './reserve-classroom-seat.service';

export class ReleaseClassroomSeatService implements ReleaseClassroomSeatUseCase {
  constructor(private readonly classroomGroupRepository: ClassroomGroupRepository) {}

  async execute(input: ReleaseClassroomSeatServiceInput): Promise<ClassroomSeatOutput> {
    const repo = input.transaction
      ? this.classroomGroupRepository.withTransaction(input.transaction)
      : this.classroomGroupRepository;

    const group = await repo.findById(input.classroomGroupId);
    if (!group) {
      throw AcademicCatalogDomainError.classroomNotFound(input.classroomGroupId);
    }

    const previousStatus = group.status;
    group.releaseSeat();

    await repo.save(group, {
      aggregateType: 'CLASSROOM_GROUP',
      aggregateId: group.classroomGroupId,
      eventType: AcademicCatalogAuditEventType.CLASSROOM_SEAT_RELEASED,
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