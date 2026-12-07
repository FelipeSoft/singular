import { randomUUID } from 'node:crypto';
import type { UserRepository } from '../../domain/user-repository';
import type {
  RevokeUserAccessForMemberInput, RevokeUserAccessForMemberOutput, RevokeUserAccessUseCase,
  RestoreUserAccessForMemberInput, RestoreUserAccessForMemberOutput, RestoreUserAccessUseCase,
  SyncMemberEmailInput, SyncMemberEmailOutput, SyncMemberEmailUseCase,
} from '../../application/facades/iam-facade';
import type { UpdateCredentialsService } from '../../application/services/update-credentials-service';
import type { InactivateUserService, ActivateUserService } from '../../application/services/change-user-status-service';
import { UserRole } from '../../domain/user-role';
import { UserStatus } from '../../domain/user-status';
import { ForbiddenOperationError } from '../../application/services/errors';
import { IamFacade } from './iam-facade';
import type { IamFacadeContract } from '../../application/facades/iam-facade';

export class IamSyncMemberEmailAdapter implements SyncMemberEmailUseCase {
  constructor(private readonly updateCredentials: UpdateCredentialsService, private readonly generateIdempotencyKey: () => string = randomUUID) {}
  async execute(input: SyncMemberEmailInput): Promise<SyncMemberEmailOutput> {
    const result = await this.updateCredentials.execute({
      targetUserId: input.userId, email: input.newEmail, currentPassword: input.currentPassword,
      actorUserId: input.actorUserId, actorRole: input.actorRole, correlationId: input.correlationId,
      idempotencyKey: this.generateIdempotencyKey(),
    });
    return { userId: result.userId, email: result.email, updatedAt: result.updatedAt };
  }
}

abstract class IamStatusAdapter {
  constructor(protected readonly repository: UserRepository, protected readonly generateIdempotencyKey: () => string = randomUUID) {}
  protected async actorRole(actorUserId: string): Promise<UserRole> {
    const actor = await this.repository.findById(actorUserId);
    if (!actor || (actor.role !== UserRole.ADMINISTRATIVE_STAFF && actor.role !== UserRole.COORDINATOR)) throw new ForbiddenOperationError();
    return actor.role;
  }
}
export class IamRevokeUserAccessAdapter extends IamStatusAdapter implements RevokeUserAccessUseCase {
  constructor(repository: UserRepository, private readonly service: InactivateUserService, generateIdempotencyKey: () => string = randomUUID) { super(repository, generateIdempotencyKey); }
  async execute(input: RevokeUserAccessForMemberInput): Promise<RevokeUserAccessForMemberOutput> {
    const actorRole = await this.actorRole(input.actorUserId);
    const result = await this.service.execute({ targetUserId: input.userId, actorUserId: input.actorUserId, actorRole, correlationId: input.correlationId, idempotencyKey: this.generateIdempotencyKey() });
    return { userId: result.userId, revoked: result.status === UserStatus.INACTIVE, status: result.status };
  }
}
export class IamRestoreUserAccessAdapter extends IamStatusAdapter implements RestoreUserAccessUseCase {
  constructor(repository: UserRepository, private readonly service: ActivateUserService, generateIdempotencyKey: () => string = randomUUID) { super(repository, generateIdempotencyKey); }
  async execute(input: RestoreUserAccessForMemberInput): Promise<RestoreUserAccessForMemberOutput> {
    const actorRole = await this.actorRole(input.actorUserId);
    const result = await this.service.execute({ targetUserId: input.userId, actorUserId: input.actorUserId, actorRole, correlationId: input.correlationId, idempotencyKey: this.generateIdempotencyKey() });
    return { userId: result.userId, restored: result.status === UserStatus.ACTIVE, status: result.status };
  }
}

export function createIamFacadeForBoundedContexts(
  repository: UserRepository,
  updateCredentials: UpdateCredentialsService,
  inactivateUser: InactivateUserService,
  activateUser: ActivateUserService,
): IamFacadeContract {
  return new IamFacade(
    repository,
    new IamSyncMemberEmailAdapter(updateCredentials),
    new IamRevokeUserAccessAdapter(repository, inactivateUser),
    new IamRestoreUserAccessAdapter(repository, activateUser),
  );
}
