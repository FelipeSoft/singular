import type { UserRepository, UserAuditMetadata } from '../../domain/user-repository';
import type { User } from '../../domain/user';
import { IdempotencyKeyConflictError } from '../../domain/user-repository';
import { UserAuditEventType } from '../../domain/user-repository';
import { UserRole } from '../../domain/user-role';
import { UserStatus } from '../../domain/user-status';
import { IamDomainError } from '../../domain/iam-domain-error';
import { ForbiddenOperationError } from './errors';

export interface ChangeUserStatusInput { targetUserId: string; actorUserId: string; actorRole: UserRole; correlationId: string; idempotencyKey: string; }
export interface ChangeUserStatusOutput { userId: string; status: UserStatus; updatedAt: Date; changed: boolean; }

abstract class ChangeUserStatusService {
  protected constructor(protected readonly repository: UserRepository) {}
  protected abstract readonly targetStatus: UserStatus;
  protected abstract readonly eventType: typeof UserAuditEventType[keyof typeof UserAuditEventType];
  protected abstract transition(user: User): void;
  async execute(input: ChangeUserStatusInput): Promise<ChangeUserStatusOutput> {
    if (input.actorRole !== UserRole.ADMINISTRATIVE_STAFF && input.actorRole !== UserRole.COORDINATOR) throw new ForbiddenOperationError();
    if (input.actorUserId === input.targetUserId && this.targetStatus === UserStatus.INACTIVE) throw IamDomainError.selfInactivationForbidden(input.targetUserId);
    const user = await this.repository.findById(input.targetUserId);
    if (!user) throw IamDomainError.userNotFound(input.targetUserId);
    const prior = await this.repository.findIdempotencyRecord?.(input.idempotencyKey);
    if (prior && (prior.userId !== input.targetUserId || prior.eventType !== this.eventType)) throw new IdempotencyKeyConflictError(input.idempotencyKey);
    if (prior) return { userId: user.userId, status: user.status, updatedAt: user.updatedAt, changed: false };
    if (user.status === this.targetStatus) return { userId: user.userId, status: user.status, updatedAt: user.updatedAt, changed: false };
    const previousStatus = user.status;
    this.transition(user);
    const audit: UserAuditMetadata = {
      eventType: this.eventType, previousStatus, newStatus: this.targetStatus,
      actorId: input.actorUserId, correlationId: input.correlationId, idempotencyKey: input.idempotencyKey,
    };
    await this.repository.save(user, audit);
    return { userId: user.userId, status: user.status, updatedAt: user.updatedAt, changed: true };
  }
}

export class InactivateUserService extends ChangeUserStatusService {
  protected readonly targetStatus = UserStatus.INACTIVE;
  protected readonly eventType = UserAuditEventType.USER_INACTIVATED;
  constructor(repository: UserRepository) { super(repository); }
  protected transition(user: User): void { user.inactivate(); }
}
export class ActivateUserService extends ChangeUserStatusService {
  protected readonly targetStatus = UserStatus.ACTIVE;
  protected readonly eventType = UserAuditEventType.USER_ACTIVATED;
  constructor(repository: UserRepository) { super(repository); }
  protected transition(user: User): void { user.activate(); }
}
