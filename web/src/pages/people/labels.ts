import type { MemberStatus } from '../../api/people'
import type { BadgeStyle } from '../../design-system/StatusBadge'
import { ROLE_LABELS } from '../../session/roles'

export const AFFILIATION_LABELS = ROLE_LABELS

export const MEMBER_STATUS: Record<MemberStatus, { label: string; tone: BadgeStyle }> = {
  ACTIVE: { label: 'Ativo', tone: 'solid' },
  INACTIVE: { label: 'Inativo', tone: 'soft' },
}
