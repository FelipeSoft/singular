import type { Role } from '../../api/auth'
import type { UserStatus } from '../../api/users'
import type { BadgeStyle } from '../../design-system/StatusBadge'
import { ALL_ROLES, ROLE_LABELS } from '../../session/roles'

export { ROLE_LABELS }

export const ACCOUNT_STATUS: Record<UserStatus, { label: string; tone: BadgeStyle }> = {
  ACTIVE: { label: 'Ativa', tone: 'solid' },
  INACTIVE: { label: 'Inativa', tone: 'soft' },
}

/** ADR-014: a secretaria não gerencia (cria, edita ou revoga) contas de coordenadores. */
export function canManageRole(actorRole: Role, targetRole: Role): boolean {
  if (actorRole === 'COORDINATOR') return true
  if (actorRole === 'ADMINISTRATIVE_STAFF') return targetRole !== 'COORDINATOR'
  return false
}

export const creatableRoles = (actorRole: Role): Role[] => ALL_ROLES.filter((role) => canManageRole(actorRole, role))
