import type { BadgeStyle } from '../design-system/StatusBadge'
import type { LessonStatus } from '../api/lessons'

export const LESSON_STATUS_META: Record<LessonStatus, { label: string; tone: BadgeStyle }> = {
  SCHEDULED: { label: 'Agendada', tone: 'soft' },
  TAUGHT: { label: 'Ministrada', tone: 'success' },
  CANCELED: { label: 'Cancelada', tone: 'danger' },
}

export const LESSON_STATUS_OPTIONS = (Object.keys(LESSON_STATUS_META) as LessonStatus[]).map((value) => ({
  value,
  label: LESSON_STATUS_META[value].label,
}))

export function parseLessonStatus(value: string | null): LessonStatus | undefined {
  return value === 'SCHEDULED' || value === 'TAUGHT' || value === 'CANCELED' ? value : undefined
}

/** `2026-12-14` → "14 de dezembro de 2026" (meio-dia local evita trocar o dia pelo fuso). */
export function formatLessonDate(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' })
}

export function formatWeekday(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long' })
}

export function formatShortDate(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
}

export function formatTimeRange(startTime: string, endTime: string): string {
  return `${startTime.slice(0, 5)}–${endTime.slice(0, 5)}`
}

export function minutesOf(time: string): number {
  const [h = 0, m = 0] = time.split(':').map(Number)
  return h * 60 + m
}

/** Data de hoje no fuso `America/Sao_Paulo`, em `aaaa-mm-dd` (spec 05 §6.2). */
export function todayIso(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Segunda-feira da semana de `date`. */
export function startOfWeek(date: string): string {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay()
  return addDays(date, day === 0 ? -6 : 1 - day)
}

export function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(0)} KB`
  return `${(size / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`
}

export function lessonClassLabel(lesson: { courseName: string | null; academicTerm: string | null; sortKey: number | null }): string {
  return [
    lesson.courseName ?? 'Curso não informado',
    lesson.academicTerm ? `Turma ${lesson.academicTerm}` : null,
    lesson.sortKey !== null ? `Período ${lesson.sortKey}` : null,
  ]
    .filter(Boolean)
    .join(' • ')
}
