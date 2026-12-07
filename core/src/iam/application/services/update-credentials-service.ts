import type { UserRepository, UserAuditMetadata } from '../../domain/user-repository';
import { IdempotencyKeyConflictError } from '../../domain/user-repository';
import { UserAuditEventType } from '../../domain/user-repository';
import { UserRole } from '../../domain/user-role';
import { UserStatus } from '../../domain/user-status';
import { normalizeEmail } from '../../domain/email';
import { IamDomainError } from '../../domain/iam-domain-error';
import type { IamQueryFacadeContract } from '../facades/iam-query-facade';
import { ForbiddenOperationError, InvalidCurrentPasswordError } from './errors';

export interface UpdateCredentialsInput {
  targetUserId: string; email?: string | null | undefined; currentPassword?: string | null | undefined; newPassword?: string | null | undefined;
  actorUserId: string; actorRole: UserRole; correlationId: string; idempotencyKey: string;
}
export interface UpdateCredentialsOutput { userId: string; email: string; updatedAt: Date; }
export class UpdateCredentialsService {
  constructor(private readonly repository: UserRepository, private readonly query: IamQueryFacadeContract) {}
  async execute(input: UpdateCredentialsInput): Promise<UpdateCredentialsOutput> {
    const target = await this.repository.findById(input.targetUserId);
    if (!target) throw IamDomainError.userNotFound(input.targetUserId);
    const isSelf = input.actorUserId === input.targetUserId;
    const isAdmin = input.actorRole === UserRole.ADMINISTRATIVE_STAFF || input.actorRole === UserRole.COORDINATOR;
    if (!isSelf && !isAdmin) throw new ForbiddenOperationError();
    const wantsEmail = typeof input.email === 'string' && input.email.trim().length > 0;
    const wantsPassword = typeof input.newPassword === 'string' && input.newPassword.length > 0;
    if (wantsPassword && !isSelf && input.actorRole === UserRole.COORDINATOR) {
      const rootCoordinator = await this.repository.findRootCoordinator?.();
      if (!rootCoordinator || rootCoordinator.userId !== input.actorUserId) throw new ForbiddenOperationError('Only the bootstrap COORDINATOR can reset another user password.');
    }
    const prior = await this.repository.findIdempotencyRecord?.(input.idempotencyKey);
    if (prior && (prior.userId !== input.targetUserId || prior.eventType !== UserAuditEventType.USER_CREDENTIALS_UPDATED)) throw new IdempotencyKeyConflictError(input.idempotencyKey);
    if (prior) return { userId: target.userId, email: target.email, updatedAt: target.updatedAt };
    if (target.status !== UserStatus.ACTIVE) throw IamDomainError.userInactive(target.userId);
    if (!wantsEmail && !wantsPassword) throw IamDomainError.validation([{ field: 'body', message: 'At least one of email or newPassword must be provided' }]);
    if (wantsEmail) {
      // Email changes always require the authenticated actor's current password. For self-service this is the target; for administration it is the operator.
      const passwordOwner = isSelf ? target : await this.repository.findById(input.actorUserId);
      if (!input.currentPassword || !passwordOwner || !(await passwordOwner.verifyPassword(input.currentPassword))) throw new InvalidCurrentPasswordError();
      const availability = await this.query.checkEmailAvailability({ email: input.email!, excludeUserId: target.userId, correlationId: input.correlationId });
      if (!availability.isAvailable) throw IamDomainError.emailAlreadyInUse(input.email!);
    }
    // Password changes are resets: the target's current password is not required.
    const emailChanged = wantsEmail && normalizeEmail(input.email!) !== target.email;
    if (!emailChanged && !wantsPassword) return { userId: target.userId, email: target.email, updatedAt: target.updatedAt };
    const previousStatus = target.status;
    await target.updateAuthenticationPair(emailChanged ? input.email! : null, wantsPassword ? input.newPassword! : null);
    const audit: UserAuditMetadata = {
      eventType: UserAuditEventType.USER_CREDENTIALS_UPDATED, previousStatus, newStatus: target.status,
      actorId: input.actorUserId, correlationId: input.correlationId, idempotencyKey: input.idempotencyKey,
      details: { emailChanged, passwordChanged: wantsPassword },
    };
    await this.repository.save(target, audit);
    return { userId: target.userId, email: target.email, updatedAt: target.updatedAt };
  }
}
