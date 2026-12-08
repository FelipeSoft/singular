import type { MemberAffiliationType, MemberStatus } from '../../api/people'
import type { BadgeStyle } from '../../design-system/StatusBadge'

export const AFFILIATION_LABELS: Record<MemberAffiliationType, string> = {
  STUDENT: 'Aluno',
  TEACHER: 'Professor',
  COORDINATOR: 'Coordenador',
  ADMINISTRATIVE_STAFF: 'Secretaria',
}

export const MEMBER_STATUS: Record<MemberStatus, { label: string; tone: BadgeStyle }> = {
  ACTIVE: { label: 'Ativo', tone: 'solid' },
  INACTIVE: { label: 'Inativo', tone: 'soft' },
}
