import type { BadgeStyle } from '../design-system/StatusBadge'

export const COURSE_STATUS_META: Record<string, { label: string; tone: BadgeStyle }> = {
  ACTIVE: { label: 'Ativo', tone: 'success' },
  INACTIVE: { label: 'Inativo', tone: 'soft' },
}

export const CLASSROOM_STATUS_META: Record<string, { label: string; tone: BadgeStyle }> = {
  OPEN: { label: 'Aberta', tone: 'outline' },
  IN_PROGRESS: { label: 'Em andamento', tone: 'success' },
  CLOSED: { label: 'Encerrada', tone: 'soft' },
  CANCELED: { label: 'Cancelada', tone: 'danger' },
}

export function statusMeta(map: Record<string, { label: string; tone: BadgeStyle }>, status: string) {
  return map[status] ?? { label: status, tone: 'soft' as const }
}

export const WEEKDAYS = [
  { value: 'SEG', label: 'Segunda-feira' },
  { value: 'TER', label: 'Terça-feira' },
  { value: 'QUA', label: 'Quarta-feira' },
  { value: 'QUI', label: 'Quinta-feira' },
  { value: 'SEX', label: 'Sexta-feira' },
  { value: 'SAB', label: 'Sábado' },
]

/** `SEG 08:00-10:00` → "Segunda-feira, 08:00–10:00". */
export function formatScheduleSlot(slot: string): string {
  const [day, range] = slot.split(' ')
  const label = WEEKDAYS.find((w) => w.value === day)?.label ?? day
  return range ? `${label}, ${range.replace('-', '–')}` : label
}

export function readPage(params: URLSearchParams): number {
  const page = Number(params.get('page'))
  return Number.isInteger(page) && page > 0 ? page : 1
}

export function classroomLabel(group: { academicTerm: string; sortKey: number }): string {
  return `Turma ${group.academicTerm} • ${group.sortKey}º período`
}
