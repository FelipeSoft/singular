import { useEffect, useState } from 'react'
import { useLocation, useParams } from 'react-router-dom'
import { getLesson, type Lesson } from '../../api/lessons'
import { ApiError } from '../../api/client'
import { Button } from '../../design-system/Button'
import { InfoBox } from '../../design-system/InfoBox'
import { PageHeader } from '../../design-system/PageHeader'
import { EmptyState, ErrorState } from '../../design-system/States'
import { StatusBadge } from '../../design-system/StatusBadge'
import { AttendanceRollCallPage } from './AttendanceRollCallPage'
import { AttendanceTrackingPage } from './AttendanceTrackingPage'

type AttendanceTab = 'roll-call' | 'records'

function formatLessonDate(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  })
}

export function LessonAttendancePage() {
  const { lessonId = '' } = useParams()
  const [lesson, setLesson] = useState<Lesson | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<ApiError | null>(null)
  const [tab, setTab] = useState<AttendanceTab>('roll-call')
  const [reloadToken, setReloadToken] = useState(0)
  // Volta para a tela de onde a frequência foi aberta (com filtros e modo), ou para o Cronograma.
  const from = (useLocation().state as { from?: string } | null)?.from
  const parent = from?.startsWith('/aulas/planejamento')
    ? { title: 'Planejamento de Aulas', to: from }
    : { title: 'Cronograma de Aulas', to: from?.startsWith('/aulas/cronograma') ? from : '/aulas/cronograma' }

  useEffect(() => {
    const controller = new AbortController()
    void getLesson(lessonId, controller.signal).then(setLesson).catch((cause: unknown) => {
      if (!(cause instanceof Error && cause.name === 'AbortError')) {
        setError(cause instanceof ApiError ? cause : new ApiError({ status: 0, code: 'UNEXPECTED_ERROR' }))
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [lessonId, reloadToken])

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={parent.title}
        titleTo={parent.to}
        trail={lesson ? ['Frequência da aula', formatLessonDate(lesson.scheduledFor)] : ['Frequência da aula']}
      />

      {loading ? (
        <div className="rounded-card border border-border p-8 text-center text-text-muted">Carregando aula…</div>
      ) : error ? (
        <ErrorState
          message={error.message}
          correlationId={error.correlationId}
          onRetry={() => {
            setLoading(true)
            setError(null)
            setReloadToken((token) => token + 1)
          }}
        />
      ) : !lesson ? (
        <EmptyState title="Aula não encontrada" />
      ) : (
        <>
          <section className="rounded-card border border-border p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="font-medium text-text">{lesson.content}</p>
              <StatusBadge
                label={lesson.status === 'TAUGHT' ? 'Ministrada' : lesson.status === 'SCHEDULED' ? 'Agendada' : 'Cancelada'}
                tone={lesson.status === 'TAUGHT' ? 'success' : lesson.status === 'CANCELED' ? 'danger' : 'soft'}
              />
            </div>
            <p className="mt-2 text-body text-text-muted">
              {formatLessonDate(lesson.scheduledFor)} • {lesson.startTime.slice(0, 5)}–{lesson.endTime.slice(0, 5)}
              {lesson.room ? ` • Sala ${lesson.room}` : ''}
            </p>
          </section>

          {lesson.status !== 'TAUGHT' ? (
            <InfoBox title="Frequência ainda indisponível">
              A chamada e os registros ficam disponíveis depois que a aula for marcada como ministrada.
            </InfoBox>
          ) : (
            <>
              <div role="tablist" aria-label="Frequência da aula" className="flex gap-2 border-b border-border">
                <Button
                  role="tab"
                  aria-selected={tab === 'roll-call'}
                  aria-controls="lesson-attendance-panel"
                  variant={tab === 'roll-call' ? 'secondary' : 'ghost'}
                  onClick={() => setTab('roll-call')}
                >
                  Chamada
                </Button>
                <Button
                  role="tab"
                  aria-selected={tab === 'records'}
                  aria-controls="lesson-attendance-panel"
                  variant={tab === 'records' ? 'secondary' : 'ghost'}
                  onClick={() => setTab('records')}
                >
                  Registros
                </Button>
              </div>
              <section id="lesson-attendance-panel" role="tabpanel" className="flex flex-col gap-6">
                {tab === 'roll-call'
                  ? <AttendanceRollCallPage lessonId={lesson.lessonId} onOpenRecords={() => setTab('records')} />
                  : <AttendanceTrackingPage lessonId={lesson.lessonId} showHeader={false} />}
              </section>
            </>
          )}
        </>
      )}
    </div>
  )
}
