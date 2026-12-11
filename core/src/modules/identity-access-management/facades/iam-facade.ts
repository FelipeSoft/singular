import type { TransactionContext } from '../../../shared/transaction-context';
import type { ActivateUserUseCase, InactivateUserUseCase, UpdateCredentialsUseCase } from '../models/services';
import { IamDomainError } from '../models/domain/iam-domain-error';
import { isUserRole, type UserRole } from '../models/domain/user-role';
import { UserStatus } from '../models/domain/user-status';
import type { UserRepository } from '../models/repositories/user-repository';
import type { PeopleManagementMemberLookup } from '../../people-management/facades/member-lookup-contract';
import type {
  IamMemberContract,
  ListAvailableUsersForMemberLinkInput,
  ListAvailableUsersForMemberLinkOutput,
} from './iam-contract';

/**
 * DTOs da spec §4.5.15, com as adições aprovadas: `idempotencyKey` (A3, repassada pelo chamador a partir
 * da sua própria operação), `actorRole` em revoke/restore (A6, para a hierarquia de perfis) e
 * `transaction` opcional (B6, para participar da transação do People Management).
 */
export interface ValidateUserForMemberLinkInput {
  userId: string;
  expectedRole: UserRole;
  correlationId: string;
}
export interface ValidateUserForMemberLinkOutput {
  exists: boolean;
  isActive: boolean;
  hasCompatibleRole: boolean;
  userId: string | null;
  role: UserRole | null;
}

export interface SyncMemberEmailInput {
  userId: string;
  newEmail: string;
  actorUserId: string;
  actorRole: UserRole;
  idempotencyKey: string;
  correlationId: string;
  transaction?: TransactionContext;
}
export interface SyncMemberEmailOutput {
  userId: string;
  email: string;
  updatedAt: Date;
}

export interface RevokeUserAccessForMemberInput {
  userId: string;
  actorUserId: string;
  actorRole: UserRole;
  idempotencyKey: string;
  correlationId: string;
  transaction?: TransactionContext;
}
export interface RevokeUserAccessForMemberOutput {
  userId: string;
  revoked: boolean;
  status: UserStatus;
}

export interface RestoreUserAccessForMemberInput {
  userId: string;
  actorUserId: string;
  actorRole: UserRole;
  idempotencyKey: string;
  correlationId: string;
  transaction?: TransactionContext;
}
export interface RestoreUserAccessForMemberOutput {
  userId: string;
  restored: boolean;
  status: UserStatus;
}

const withTransaction = (transaction: TransactionContext | undefined) =>
  transaction === undefined ? {} : { transaction };

/** Facade pública do IAM, consumida pelo People Management (spec §4.5.15). */
export class IamFacade implements IamMemberContract {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly updateCredentialsService: UpdateCredentialsUseCase,
    private readonly inactivateUserService: InactivateUserUseCase,
    private readonly activateUserService: ActivateUserUseCase,
    private readonly linkedUserIdsLookup: Pick<PeopleManagementMemberLookup, 'findLinkedUserIds'>,
  ) {}

  /** Somente leitura. `hasCompatibleRole` = igualdade entre `User.role` e o perfil esperado (os enums são 1:1). */
  async validateUserForMemberLink(input: ValidateUserForMemberLinkInput): Promise<ValidateUserForMemberLinkOutput> {
    if (!isUserRole(input.expectedRole)) {
      throw IamDomainError.validation([{ field: 'expectedRole', message: 'Invalid role' }]);
    }
    const user = await this.userRepository.findById(input.userId);
    if (!user) return { exists: false, isActive: false, hasCompatibleRole: false, userId: null, role: null };
    return {
      exists: true,
      isActive: user.status === UserStatus.ACTIVE,
      hasCompatibleRole: user.role === input.expectedRole,
      userId: user.userId,
      role: user.role,
    };
  }

  async listAvailableUsersForMemberLink(
    input: ListAvailableUsersForMemberLinkInput,
  ): Promise<ListAvailableUsersForMemberLinkOutput> {
    if (!isUserRole(input.expectedRole)) {
      throw IamDomainError.validation([{ field: 'expectedRole', message: 'Invalid role' }]);
    }
    const search = input.search.trim().toLowerCase();
    if (search.length < 2) {
      throw IamDomainError.validation([{ field: 'search', message: 'Search must contain at least 2 characters' }]);
    }
    if (!Number.isInteger(input.page) || input.page < 1) {
      throw IamDomainError.validation([{ field: 'page', message: 'Page must be an integer greater than or equal to 1' }]);
    }
    if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 100) {
      throw IamDomainError.validation([{ field: 'limit', message: 'Limit must be an integer between 1 and 100' }]);
    }

    const offset = (input.page - 1) * input.limit;
    const items: ListAvailableUsersForMemberLinkOutput['items'] = [];
    let total = 0;
    let sourcePage = 1;
    let sourceTotal = 0;
    const sourceLimit = 100;

    do {
      const users = await this.userRepository.findPage({
        page: sourcePage,
        limit: sourceLimit,
        role: input.expectedRole,
        status: UserStatus.ACTIVE,
        search,
      });
      sourceTotal = users.total;
      if (users.items.length === 0) break;

      const linkedUserIds = new Set(
        await this.linkedUserIdsLookup.findLinkedUserIds(
          users.items.map((user) => user.userId),
          input.correlationId,
        ),
      );
      for (const user of users.items) {
        if (linkedUserIds.has(user.userId)) continue;
        if (total >= offset && items.length < input.limit) {
          items.push({
            userId: user.userId,
            email: user.email,
            role: user.role,
            status: user.status,
          });
        }
        total += 1;
      }
      sourcePage += 1;
    } while ((sourcePage - 1) * sourceLimit < sourceTotal);

    return { items, page: input.page, limit: input.limit, total };
  }

  async syncMemberEmail(input: SyncMemberEmailInput): Promise<SyncMemberEmailOutput> {
    const out = await this.updateCredentialsService.execute({
      targetUserId: input.userId,
      email: input.newEmail,
      actorUserId: input.actorUserId,
      actorRole: input.actorRole,
      idempotencyKey: input.idempotencyKey,
      correlationId: input.correlationId,
      ...withTransaction(input.transaction),
    });
    return { userId: out.userId, email: out.email, updatedAt: out.updatedAt };
  }

  /**
   * Idempotente (B6): se a conta já está `INACTIVE` o use case recusa a transição e a Facade responde
   * sucesso sem novo audit. Demais erros (404, auto-inativação, conflito de chave) são propagados.
   */
  async revokeUserAccessForMember(input: RevokeUserAccessForMemberInput): Promise<RevokeUserAccessForMemberOutput> {
    try {
      const out = await this.inactivateUserService.execute({
        targetUserId: input.userId,
        actorUserId: input.actorUserId,
        actorRole: input.actorRole,
        idempotencyKey: input.idempotencyKey,
        correlationId: input.correlationId,
        ...withTransaction(input.transaction),
      });
      return { userId: out.userId, revoked: out.status === UserStatus.INACTIVE, status: out.status };
    } catch (error) {
      if (error instanceof IamDomainError && error.code === 'IAM_INVALID_STATUS_TRANSITION') {
        return { userId: input.userId, revoked: true, status: UserStatus.INACTIVE };
      }
      throw error;
    }
  }

  /** Idempotente (B6): conta já `ACTIVE` responde sucesso sem novo audit. */
  async restoreUserAccessForMember(input: RestoreUserAccessForMemberInput): Promise<RestoreUserAccessForMemberOutput> {
    try {
      const out = await this.activateUserService.execute({
        targetUserId: input.userId,
        actorUserId: input.actorUserId,
        actorRole: input.actorRole,
        idempotencyKey: input.idempotencyKey,
        correlationId: input.correlationId,
        ...withTransaction(input.transaction),
      });
      return { userId: out.userId, restored: out.status === UserStatus.ACTIVE, status: out.status };
    } catch (error) {
      if (error instanceof IamDomainError && error.code === 'IAM_INVALID_STATUS_TRANSITION') {
        return { userId: input.userId, restored: true, status: UserStatus.ACTIVE };
      }
      throw error;
    }
  }
}
