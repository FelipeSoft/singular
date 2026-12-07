import type { TransactionContext } from '../../../../shared/transaction-context';
import type { IamQueryFacade } from '../../facades/iam-query-facade';
import { normalizeEmail } from '../domain/email';
import { IamDomainError } from '../domain/iam-domain-error';
import { User } from '../domain/user';
import { UserAccessPolicy } from '../domain/user-access-policy';
import type { UserRole } from '../domain/user-role';
import { UserStatus } from '../domain/user-status';
import { UserAuditEventType, type UserRepository } from '../repositories/user-repository';

/** Spec §4.5.6 + `actorRole` (A6) + `transaction` opcional (B6) + datas (A8). */
export interface CreateUserServiceInput {
  idempotencyKey: string;
  email: string;
  plainPassword: string;
  role: UserRole;
  actorUserId: string;
  actorRole: UserRole;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface CreateUserOutput {
  userId: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateUserUseCase {
  execute(input: CreateUserServiceInput): Promise<CreateUserOutput>;
}

const toOutput = (user: User): CreateUserOutput => ({
  userId: user.userId,
  email: user.email,
  role: user.role,
  status: user.status,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

export class CreateUserService implements CreateUserUseCase {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly iamQueryFacade: IamQueryFacade,
  ) {}

  async execute(input: CreateUserServiceInput): Promise<CreateUserOutput> {
    UserAccessPolicy.assertCanCreate(input.actorRole, input.role);

    // Replay (ADR-009/A7): devolve a conta original, desde que o pedido seja o mesmo.
    const original = await this.findReplay(input);
    if (original) return original;

    const user = await User.create({ email: input.email, plainPassword: input.plainPassword, role: input.role });

    const availability = await this.iamQueryFacade.checkEmailAvailability({
      email: user.email,
      correlationId: input.correlationId,
    });
    if (!availability.isAvailable) {
      // Corrida: a requisição irmã com a mesma chave pode ter acabado de gravar a conta.
      const raced = await this.findReplay(input);
      if (raced) return raced;
      throw IamDomainError.emailAlreadyInUse(user.email);
    }

    const repository = input.transaction ? this.userRepository.withTransaction(input.transaction) : this.userRepository;
    const persisted = await repository.create(user, input.idempotencyKey, {
      eventType: UserAuditEventType.USER_CREATED,
      previousStatus: null,
      newStatus: UserStatus.ACTIVE,
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
      details: { role: user.role },
    });
    return toOutput(persisted);
  }

  private async findReplay(input: CreateUserServiceInput): Promise<CreateUserOutput | null> {
    const original = await this.iamQueryFacade.findUserByIdempotencyKey({
      idempotencyKey: input.idempotencyKey,
      correlationId: input.correlationId,
    });
    if (!original) return null;
    if (original.email !== normalizeEmail(input.email) || original.role !== input.role) {
      throw IamDomainError.idempotencyKeyConflict(input.idempotencyKey);
    }
    return {
      userId: original.userId,
      email: original.email,
      role: original.role,
      status: original.status,
      createdAt: original.createdAt,
      updatedAt: original.updatedAt,
    };
  }
}
