import type { TransactionContext } from '../../../../shared/transaction-context';
import { AcademicCatalogDomainError } from '../domain/academic-catalog-domain-error';
import type { ClassroomGroupStatus } from '../domain/classroom-group';
import {
  AcademicCatalogAuditEventType,
  type ClassroomGroupRepository,
} from '../repositories/classroom-group-repository';

export interface StartClassroomClassesServiceInput {
  idempotencyKey: string;
  classroomGroupId: string;
  actorUserId: string;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface ClassroomLifecycleOutput {
  classroomGroupId: string;
  status: ClassroomGroupStatus;
  updatedAt: Date;
}

export interface StartClassroomClassesUseCase {
  execute(input: StartClassroomClassesServiceInput): Promise<ClassroomLifecycleOutput>;
}

export class StartClassroomClassesService implements StartClassroomClassesUseCase {
  constructor(private readonly classroomGroupRepository: ClassroomGroupRepository) {}

  async execute(input: StartClassroomClassesServiceInput): Promise<ClassroomLifecycleOutput> {
    const repo = input.transaction
      ? this.classroomGroupRepository.withTransaction(input.transaction)
      : this.classroomGroupRepository;

    const group = await repo.findById(input.classroomGroupId);
    if (!group) {
      throw AcademicCatalogDomainError.classroomNotFound(input.classroomGroupId);
    }

    const previousStatus = group.status;
    group.startClasses();

    await repo.save(group, {
      aggregateType: 'CLASSROOM_GROUP',
      aggregateId: group.classroomGroupId,
      eventType: AcademicCatalogAuditEventType.CLASSROOM_CLASSES_STARTED,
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