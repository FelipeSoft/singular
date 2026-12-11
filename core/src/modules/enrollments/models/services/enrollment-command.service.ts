import type { TransactionContext } from '../../../../shared/transaction-context';
import type { Enrollment } from '../domain/enrollment';
import type { EnrollmentEventType } from '../domain/enrollment-event';
import type { EnrollmentProps } from '../domain/enrollment-props';
import { EnrollmentsDomainError } from '../domain/enrollments-domain-error';
import type { EnrollmentCommand, EnrollmentRepository, StoredEnrollmentResult } from '../repositories/enrollment-repository';

export interface EnrollmentCommandInput {
  enrollmentId: string;
  actorId: string;
  correlationId: string;
  idempotencyKey: string;
}

interface CommandResult {
  snapshot: EnrollmentProps;
  classroomVersion?: number;
}

interface EnrollmentMutation {
  commandType: EnrollmentCommand;
  primaryEvent: EnrollmentEventType | ((enrollment: Enrollment) => EnrollmentEventType);
  authorize?: (enrollment: Enrollment) => void;
  update(enrollment: Enrollment, transaction: TransactionContext): Promise<number | void> | void;
  afterSave?: (enrollment: Enrollment, transaction: TransactionContext) => Promise<void>;
  replayCurrent?: boolean;
}

export function storeEnrollmentResult(result: CommandResult): StoredEnrollmentResult {
  const { snapshot, ...other } = result;
  const lock = snapshot.lockRequest;
  return {
    ...other,
    snapshot: {
      ...snapshot,
      createdAt: snapshot.createdAt.toISOString(),
      updatedAt: snapshot.updatedAt.toISOString(),
      lockRequest: lock && { ...lock, requestedAt: lock.requestedAt.toISOString(), decidedAt: lock.decidedAt?.toISOString() ?? null },
    },
  };
}

export function readEnrollmentResult(result: StoredEnrollmentResult | null): CommandResult {
  if (!result) throw new Error('Missing replay result for enrollment command');
  const { snapshot, ...other } = result;
  const lock = snapshot.lockRequest;
  return {
    ...other,
    snapshot: {
      ...snapshot,
      createdAt: new Date(snapshot.createdAt),
      updatedAt: new Date(snapshot.updatedAt),
      lockRequest: lock && { ...lock, requestedAt: new Date(lock.requestedAt), decidedAt: lock.decidedAt === null ? null : new Date(lock.decidedAt) },
    },
  };
}

export class EnrollmentCommandService {
  constructor(private readonly repository: EnrollmentRepository) {}

  execute(input: EnrollmentCommandInput, mutation: EnrollmentMutation, transaction?: TransactionContext): Promise<CommandResult> {
    return this.repository.withTransaction(async (tx) => {
      await this.repository.lockCommandKey(input.idempotencyKey, tx);
      const enrollment = await this.repository.findByIdForUpdate(input.enrollmentId, tx);
      if (!enrollment) throw EnrollmentsDomainError.notFound(input.enrollmentId);
      mutation.authorize?.(enrollment);

      const processed = await this.repository.findProcessedCommand(input.idempotencyKey, tx);
      if (processed) {
        if (processed.enrollmentId !== enrollment.enrollmentId || processed.commandType !== mutation.commandType) {
          throw EnrollmentsDomainError.idempotencyKeyConflict();
        }
        return mutation.replayCurrent ? { snapshot: enrollment.toSnapshot() } : readEnrollmentResult(processed.replayResult);
      }

      const version = await mutation.update(enrollment, tx);
      const result = { snapshot: enrollment.toSnapshot(), ...(typeof version === 'number' ? { classroomVersion: version } : {}) };
      await this.repository.save(enrollment, {
        actorId: input.actorId, correlationId: input.correlationId, idempotencyKey: input.idempotencyKey,
        commandType: mutation.commandType,
        primaryEvent: typeof mutation.primaryEvent === 'string' ? mutation.primaryEvent : mutation.primaryEvent(enrollment),
        ...(mutation.replayCurrent ? {} : { replayResult: storeEnrollmentResult(result) }),
      }, tx);
      await mutation.afterSave?.(enrollment, tx);
      return result;
    }, transaction);
  }
}
