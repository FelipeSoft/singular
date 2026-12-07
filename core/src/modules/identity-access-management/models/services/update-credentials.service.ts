import type { TransactionContext } from '../../../../shared/transaction-context';
import type { IamQueryFacade } from '../../facades/iam-query-facade';
import { normalizeEmail } from '../domain/email';
import { IamDomainError } from '../domain/iam-domain-error';
import { UserAccessPolicy } from '../domain/user-access-policy';
import { UserRole } from '../domain/user-role';
import { UserStatus } from '../domain/user-status';
import { UserAuditEventType, type UserRepository } from '../repositories/user-repository';

/** Spec §4.5.8 + `idempotencyKey` (A3) + `transaction` opcional (B6). */
export interface UpdateCredentialsInput {
  targetUserId: string;
  email?: string | null;
  currentPassword?: string | null;
  newPassword?: string | null;
  actorUserId: string;
  actorRole: UserRole;
  idempotencyKey: string;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface UpdateCredentialsOutput {
  userId: string;
  email: string;
  updatedAt: Date;
}

export interface UpdateCredentialsUseCase {
  execute(input: UpdateCredentialsInput): Promise<UpdateCredentialsOutput>;
}

const present = (value: string | null | undefined): value is string => typeof value === 'string' && value.length > 0;

export class UpdateCredentialsService implements UpdateCredentialsUseCase {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly iamQueryFacade: IamQueryFacade,
  ) {}

  async execute(input: UpdateCredentialsInput): Promise<UpdateCredentialsOutput> {
    const isOwner = input.actorUserId === input.targetUserId;
    // Quem não é titular nem gerencia contas recebe 403 antes de qualquer consulta (não revela existência).
    if (!isOwner) {
      UserAccessPolicy.assertCanUpdateCredentials({
        actorUserId: input.actorUserId,
        actorRole: input.actorRole,
        targetUserId: input.targetUserId,
        targetRole: UserRole.STUDENT,
      });
    }

    const repository = input.transaction ? this.userRepository.withTransaction(input.transaction) : this.userRepository;
    const user = await repository.findById(input.targetUserId);
    if (!user) throw IamDomainError.userNotFound(input.targetUserId);

    UserAccessPolicy.assertCanUpdateCredentials({
      actorUserId: input.actorUserId,
      actorRole: input.actorRole,
      targetUserId: user.userId,
      targetRole: user.role,
    });

    // Replay legítimo (A7): mesma chave, mesmo usuário, mesmo tipo de operação.
    const processed = await repository.findProcessedOperation(input.idempotencyKey);
    if (processed) {
      if (processed.userId !== user.userId || processed.eventType !== UserAuditEventType.USER_CREDENTIALS_UPDATED) {
        throw IamDomainError.idempotencyKeyConflict(input.idempotencyKey);
      }
      return { userId: user.userId, email: user.email, updatedAt: user.updatedAt };
    }

    if (user.status !== UserStatus.ACTIVE) throw IamDomainError.userInactive(user.userId);

    const emailProvided = present(input.email) && input.email.trim().length > 0;
    const passwordProvided = present(input.newPassword);

    if (isOwner && passwordProvided) {
      if (!present(input.currentPassword)) {
        throw IamDomainError.validation([
          { field: 'currentPassword', message: 'Current password is required to change the password' },
        ]);
      }
      if (!(await user.verifyPassword(input.currentPassword))) {
        throw IamDomainError.invalidCredentials('Current password is incorrect or session is invalid.');
      }
    }

    if (emailProvided && normalizeEmail(input.email!) !== user.email) {
      const availability = await this.iamQueryFacade.checkEmailAvailability({
        email: input.email!,
        excludeUserId: user.userId,
        correlationId: input.correlationId,
      });
      if (!availability.isAvailable) throw IamDomainError.emailAlreadyInUse(input.email!);
    }

    const before = user.updatedAt.getTime();
    await user.updateAuthenticationPair(emailProvided ? input.email! : null, passwordProvided ? input.newPassword! : null);
    if (user.updatedAt.getTime() === before) {
      return { userId: user.userId, email: user.email, updatedAt: user.updatedAt }; // no-op
    }

    await repository.save(user, {
      eventType: UserAuditEventType.USER_CREDENTIALS_UPDATED,
      previousStatus: UserStatus.ACTIVE,
      newStatus: UserStatus.ACTIVE,
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
      details: { emailChanged: emailProvided, passwordChanged: passwordProvided },
    });
    return { userId: user.userId, email: user.email, updatedAt: user.updatedAt };
  }
}
