import type { ReactNode } from 'react'
import { Clock, MapPin } from 'lucide-react'
import type { LessonListItem } from '../../api/lessons'
import { StatusBadge } from '../../design-system/StatusBadge'
import { LESSON_STATUS_META, formatLessonDate, formatTimeRange, lessonClassLabel } from '../lesson-format'

/** Cartão de aula (spec 05 §5.4): data em destaque, disciplina, horário, turma e sala. */
export function LessonCard({ lesson, subtitle, actions }: { lesson: LessonListItem; subtitle?: ReactNode; actions?: ReactNode }) {
  const status = LESSON_STATUS_META[lesson.status]
  const date = new Date(`${lesson.scheduledFor}T12:00:00`)
  return (
    <article className="flex flex-wrap items-center gap-5 rounded-card border border-border bg-background p-5">
      <div className="flex w-16 shrink-0 flex-col items-center rounded-card bg-surface-muted py-2 text-center" aria-hidden="true">
        <span className="text-caption font-medium text-text-muted uppercase">
          {date.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')}
        </span>
        <span className="text-page-title leading-none font-bold">{String(date.getDate()).padStart(2, '0')}</span>
        <span className="text-caption text-text-muted">{date.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}</span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <h2 className="text-section-title font-semibold text-text">{lesson.subjectName ?? 'Disciplina não informada'}</h2>
          <StatusBadge label={status.label} tone={status.tone} />
        </div>
        <p className="text-body text-text-muted">{lessonClassLabel(lesson)}</p>
        <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-body font-medium text-text">
          <span className="sr-only">{formatLessonDate(lesson.scheduledFor)}</span>
          <span className="inline-flex items-center gap-1.5">
            <Clock size={15} aria-hidden="true" className="text-icon" />
            {formatTimeRange(lesson.startTime, lesson.endTime)}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <MapPin size={15} aria-hidden="true" className="text-icon" />
            {lesson.room ? lesson.room : 'Sala a definir'}
          </span>
        </p>
        {subtitle && <div className="mt-1 text-body text-text-muted">{subtitle}</div>}
        {lesson.content && <p className="mt-2 line-clamp-2 text-body text-text-muted">{lesson.content}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center justify-end gap-2">{actions}</div>}
    </article>
  )
}
