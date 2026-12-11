import type { TransactionContext } from '../../../../shared/transaction-context';
import { AcademicCatalogDomainError } from '../domain/academic-catalog-domain-error';
import type { ClassroomLifecycleOutput } from './start-classroom-classes.service';
import {
  AcademicCatalogAuditEventType,
  type ClassroomGroupRepository,
} from '../repositories/classroom-group-repository';

export interface CancelClassroomGroupServiceInput {
  idempotencyKey: string;
  classroomGroupId: string;
  actorUserId: string;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface CancelClassroomGroupUseCase {
  execute(input: CancelClassroomGroupServiceInput): Promise<ClassroomLifecycleOutput>;
}

export type { ClassroomLifecycleOutput } from './start-classroom-classes.service';

export class CancelClassroomGroupService implements CancelClassroomGroupUseCase {
  constructor(private readonly classroomGroupRepository: ClassroomGroupRepository) {}

  async execute(input: CancelClassroomGroupServiceInput): Promise<ClassroomLifecycleOutput> {
    const repo = input.transaction
      ? this.classroomGroupRepository.withTransaction(input.transaction)
      : this.classroomGroupRepository;

    const group = await repo.findById(input.classroomGroupId);
    if (!group) {
      throw AcademicCatalogDomainError.classroomNotFound(input.classroomGroupId);
    }

    const previousStatus = group.status;
    group.cancel();

    await repo.save(group, {
      aggregateType: 'CLASSROOM_GROUP',
      aggregateId: group.classroomGroupId,
      eventType: AcademicCatalogAuditEventType.CLASSROOM_GROUP_CANCELLED,
      previousStatus,
      newStatus: group.status,
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
    });

    return {
      classroomGroupId: group.classroomGroupId,
      status: group.status,
      updatedAt: group.updatedAt,
    };
  }
}