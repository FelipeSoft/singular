import type { AttendanceStatus, JustificationStatus } from '../api/attendance'
import type { BadgeStyle } from '../design-system/StatusBadge'

export const ATTENDANCE_STATUS_META: Record<AttendanceStatus, { label: string; tone: BadgeStyle }> = {
  PENDING: { label: 'Pendente', tone: 'soft' },
  PRESENT: { label: 'Presente', tone: 'success' },
  ABSENT: { label: 'Falta', tone: 'danger' },
  PARTIAL_ABSENCE: { label: 'Falta parcial', tone: 'warning' },
  EXCUSED_ABSENCE: { label: 'Falta justificada', tone: 'warning' },
}

export const JUSTIFICATION_STATUS_META: Record<JustificationStatus, { label: string; tone: BadgeStyle }> = {
  PENDING: { label: 'Aguardando análise', tone: 'warning' },
  APPROVED: { label: 'Aprovada', tone: 'success' },
  REJECTED: { label: 'Recusada', tone: 'danger' },
}

export function formatDateTimeBr(isoDateTime: string): string {
  const date = new Date(isoDateTime)
  if (Number.isNaN(date.getTime())) return isoDateTime
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}