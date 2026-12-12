import { useCallback, type ReactNode } from 'react'
import { getLessonDetails, type LessonListItem } from '../../api/lessons'
import { useLoad } from '../../api/useLoad'
import { Button } from '../../design-system/Button'
import { Dialog } from '../../design-system/Dialog'
import { ErrorState } from '../../design-system/States'
import { StatusBadge } from '../../design-system/StatusBadge'
import { LESSON_STATUS_META, formatLessonDate, formatTimeRange, lessonClassLabel } from '../lesson-format'
import { LessonMaterials } from './LessonMaterials'

/** Detalhe da aula (`GET /lessons/:lessonId`): plano, sala e materiais para baixar. */
export function LessonDetailsDialog({
  lesson,
  canManageMaterials,
  actions,
  onClose,
  onChanged,
}: {
  lesson: LessonListItem
  canManageMaterials: boolean
  actions?: ReactNode
  onClose(): void
  onChanged?(): void
}) {
  const load = useCallback((signal: AbortSignal) => getLessonDetails(lesson.lessonId, signal), [lesson.lessonId])
  const details = useLoad(load)
  const current = details.data ?? details.last
  const status = LESSON_STATUS_META[current?.status ?? lesson.status]

  return (
    <Dialog
      open
      title={lesson.subjectName ?? 'Aula'}
      description={lessonClassLabel(lesson)}
      onClose={onClose}
      footer={
        <>
          {actions}
          <Button variant="secondary" onClick={onClose}>
            Fechar
          </Button>
        </>
      }
    >
      <div className="flex max-h-[60svh] flex-col gap-5 overflow-y-auto pr-1">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-body">
          <dt className="text-text-muted">Situação</dt>
          <dd><StatusBadge label={status.label} tone={status.tone} /></dd>
          <dt className="text-text-muted">Data</dt>
          <dd>{formatLessonDate(lesson.scheduledFor)}</dd>
          <dt className="text-text-muted">Horário</dt>
          <dd>{formatTimeRange(lesson.startTime, lesson.endTime)} ({lesson.lessonDurationMinutes} min)</dd>
          <dt className="text-text-muted">Sala</dt>
          <dd>{(current ?? lesson).room ?? 'Sala a definir'}</dd>
        </dl>
        <div className="flex flex-col gap-1">
          <p className="text-body font-semibold">{(current?.status ?? lesson.status) === 'TAUGHT' ? 'Conteúdo ministrado' : 'Plano de aula'}</p>
          <p className="text-body whitespace-pre-wrap text-text-muted">{(current ?? lesson).content}</p>
        </div>
        {details.error ? (
          <ErrorState message={details.error.message} correlationId={details.error.correlationId} onRetry={details.reload} />
        ) : !current ? (
          <p className="text-body text-text-muted">Carregando materiais…</p>
        ) : (
          <LessonMaterials
            details={current}
            canManage={canManageMaterials}
            onChanged={() => {
              details.reload()
              onChanged?.()
            }}
          />
        )}
      </div>
    </Dialog>
  )
}
