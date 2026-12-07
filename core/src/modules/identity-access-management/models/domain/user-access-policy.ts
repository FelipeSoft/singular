import { IamDomainError } from './iam-domain-error';
import { UserRole } from './user-role';

const MSG_CREATE = 'You do not have permission to create user accounts with this role.';
const MSG_STATUS = 'You do not have permission to change user account status.';
const MSG_CREDENTIALS = 'You do not have permission to update these credentials.';
const MSG_LIST = 'You do not have permission to view user accounts.';

export interface UpdateCredentialsAccessInput {
  actorUserId: string;
  actorRole: UserRole;
  targetUserId: string;
  targetRole: UserRole;
}

/**
 * Hierarquia de perfis (A6): COORDINATOR gerencia todas as contas; ADMINISTRATIVE_STAFF gerencia
 * todas exceto contas COORDINATOR; STUDENT/TEACHER só alteram as próprias credenciais.
 * O titular sempre pode alterar as próprias credenciais.
 */
function canManage(actorRole: UserRole, targetRole: UserRole): boolean {
  if (actorRole === UserRole.COORDINATOR) return true;
  if (actorRole === UserRole.ADMINISTRATIVE_STAFF) return targetRole !== UserRole.COORDINATOR;
  return false;
}

export const UserAccessPolicy = {
  assertCanCreate(actorRole: UserRole, targetRole: UserRole): void {
    if (!canManage(actorRole, targetRole)) throw IamDomainError.forbidden(MSG_CREATE);
  },

  assertCanChangeStatus(actorRole: UserRole, targetRole: UserRole): void {
    if (!canManage(actorRole, targetRole)) throw IamDomainError.forbidden(MSG_STATUS);
  },

  /**
   * Consulta de contas: só COORDINATOR e ADMINISTRATIVE_STAFF. Ver não é gerenciar, então
   * ADMINISTRATIVE_STAFF também enxerga as contas COORDINATOR (decisão de 2026-12-07).
   */
  assertCanList(actorRole: UserRole): void {
    if (actorRole !== UserRole.COORDINATOR && actorRole !== UserRole.ADMINISTRATIVE_STAFF) {
      throw IamDomainError.forbidden(MSG_LIST);
    }
  },

  assertCanUpdateCredentials(input: UpdateCredentialsAccessInput): void {
    if (input.actorUserId === input.targetUserId) return;
    if (!canManage(input.actorRole, input.targetRole)) throw IamDomainError.forbidden(MSG_CREDENTIALS);
  },
} as const;
