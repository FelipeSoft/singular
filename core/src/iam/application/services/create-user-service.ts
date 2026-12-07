import { v4 as uuidv4 } from 'uuid';
import type { IamQueryFacadeContract } from '../facades/iam-query-facade';
import type { UserRepository } from '../../domain/user-repository';
import { UserAuditEventType } from '../../domain/user-repository';
import { User } from '../../domain/user';
import { UserRole, USER_ROLES, isUserRole } from '../../domain/user-role';
import { UserStatus } from '../../domain/user-status';
import { IamDomainError } from '../../domain/iam-domain-error';
import { ForbiddenOperationError } from './errors';


/** Explicit least-privilege matrix agreed for IAM user provisioning. */
export const USER_CREATION_PERMISSIONS: Readonly<Record<UserRole, readonly UserRole[]>> = {
  [UserRole.ADMINISTRATIVE_STAFF]: [UserRole.ADMINISTRATIVE_STAFF, UserRole.TEACHER, UserRole.STUDENT],
  [UserRole.COORDINATOR]: USER_ROLES,
  [UserRole.TEACHER]: [],
  [UserRole.STUDENT]: [],
};

export interface CreateUserInput {
  idempotencyKey: string; email: string; plainPassword: string; role: UserRole;
  actorUserId: string; actorRole: UserRole; correlationId: string;
}
export interface CreateUserOutput { userId: string; email: string; role: UserRole; status: UserStatus; createdAt: Date; updatedAt: Date; }

export class CreateUserService {
  constructor(private readonly repository: UserRepository, private readonly iamQuery: IamQueryFacadeContract) {}
  async execute(input: CreateUserInput): Promise<CreateUserOutput> {
    if (!isUserRole(input.role)) throw IamDomainError.validation([{ field: 'role', message: 'Invalid role' }]);
    if (!USER_CREATION_PERMISSIONS[input.actorRole]?.includes(input.role)) {
      throw new ForbiddenOperationError(input.actorRole === UserRole.ADMINISTRATIVE_STAFF && input.role === UserRole.COORDINATOR
        ? 'ADMINISTRATIVE_STAFF cannot create COORDINATOR accounts.'
        : 'The actor role cannot create an account with the requested role.');
    }
    const replay = await this.iamQuery.findUserByIdempotencyKey({ idempotencyKey: input.idempotencyKey, correlationId: input.correlationId });
    if (replay) return { userId: replay.userId, email: replay.email, role: replay.role, status: replay.status, createdAt: replay.createdAt, updatedAt: replay.updatedAt };
    const availability = await this.iamQuery.checkEmailAvailability({ email: input.email, correlationId: input.correlationId });
    if (!availability.isAvailable) throw IamDomainError.emailAlreadyInUse(input.email);
    const user = await User.create({ email: input.email, plainPassword: input.plainPassword, role: input.role });
    const audit = {
      eventType: UserAuditEventType.USER_CREATED, previousStatus: null, newStatus: UserStatus.ACTIVE,
      actorId: input.actorUserId, correlationId: input.correlationId, idempotencyKey: input.idempotencyKey,
      details: { role: input.role },
    } as const;
    const saved = await this.repository.create(user, input.idempotencyKey, audit);
    const result = saved.toSnapshot();
    return { userId: result.userId, email: result.email, role: result.role, status: result.status, createdAt: result.createdAt, updatedAt: result.updatedAt };
  }
}
