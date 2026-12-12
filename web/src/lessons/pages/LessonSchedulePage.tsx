import { useCallback, useMemo, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Ban, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, ClipboardCheck, Eye, List } from 'lucide-react'
import { newIdempotencyKey } from '../../api/client'
import { listStudentActiveEnrollmentScopes } from '../../api/enrollments'
import { cancelLesson, listAllLessons, listLessons, type LessonListItem, type ListLessonsQuery } from '../../api/lessons'
import type { Paginated } from '../../api/pagination'
import { listAllActiveTeachers } from '../../api/people'
import { useLoad } from '../../api/useLoad'
import { Button } from '../../design-system/Button'
import { ConfirmDialog } from '../../design-system/ConfirmDialog'
import { FilterBar } from '../../design-system/FilterBar'
import { PageHeader } from '../../design-system/PageHeader'
import { Pagination } from '../../design-system/Pagination'
import { Select } from '../../design-system/Select'
import { EmptyState, ErrorState } from '../../design-system/States'
import { TextField } from '../../design-system/TextField'
import { useToast } from '../../design-system/toast-context'
import { useCurrentUser } from '../../session/session-context'
import { LessonCard } from '../components/LessonCard'
import { LessonDetailsDialog } from '../components/LessonDetailsDialog'
import { TeachLessonDialog } from '../components/TeachLessonDialog'
import { WeekAgenda } from '../components/WeekAgenda'
import {
  LESSON_STATUS_OPTIONS,
  addDays,
  formatLessonDate,
  formatShortDate,
  parseLessonStatus,
  startOfWeek,
  todayIso,
} from '../lesson-format'

const PAGE_SIZE = 20
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface ScheduleQuery {
  mode: 'lista' | 'agenda'
  status?: ListLessonsQuery['status']
  startDate?: string
  endDate?: string
  page: number
  week: string
}

function readQuery(params: URLSearchParams): ScheduleQuery {
  const page = Number(params.get('page'))
  const de = params.get('de') ?? ''
  const ate = params.get('ate') ?? ''
  const semana = params.get('semana') ?? ''
  return {
    mode: params.get('modo') === 'agenda' ? 'agenda' : 'lista',
    status: parseLessonStatus(params.get('situacao')),
    startDate: DATE.test(de) ? de : undefined,
    endDate: DATE.test(ate) ? ate : undefined,
    page: Number.isInteger(page) && page > 0 ? page : 1,
    week: startOfWeek(DATE.test(semana) ? semana : todayIso()),
  }
}

/** Aulas do aluno: uma consulta por turma + disciplina das matrículas ativas (a API exige os dois). */
async function loadStudentLessons(signal: AbortSignal): Promise<LessonListItem[]> {
  const enrollments = []
  let page = 1
  for (;;) {
    const result = await listStudentActiveEnrollmentScopes(page, signal)
    enrollments.push(...result.data)
    if (result.data.length === 0 || page * result.meta.limit >= result.meta.total) break
    page += 1
  }
  const selections = [
    ...new Map(
      enrollments.flatMap((e) =>
        e.subjectIds.map((subjectId) => [`${e.classroomGroupId.toLowerCase()}:${subjectId.toLowerCase()}`, { classroomGroupId: e.classroomGroupId, subjectId }] as const),
      ),
    ).values(),
  ]
  const lessons: LessonListItem[] = []
  for (let i = 0; i < selections.length; i += 4) {
    const batch = await Promise.all(selections.slice(i, i + 4).map((s) => listAllLessons(s, signal)))
    lessons.push(...batch.flat())
  }
  return lessons.sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor) || a.startTime.localeCompare(b.startTime) || a.lessonId.localeCompare(b.lessonId))
}

type ScheduleData = { kind: 'page'; page: Paginated<LessonListItem> } | { kind: 'all'; lessons: LessonListItem[] }

/**
 * Cronograma de Aulas (spec 05 §5.5.2): lista ou agenda. Também concentra a antiga "Execução de
 * Aulas" (marcar como ministrada, cancelar, abrir a chamada) e os materiais da aula.
 */
export function LessonSchedulePage() {
  const user = useCurrentUser()
  const navigate = useNavigate()
  const location = useLocation()
  const toast = useToast()
  const isStudent = user.role === 'STUDENT'
  const isTeacher = user.role === 'TEACHER'
  const isManager = user.role === 'COORDINATOR' || user.role === 'ADMINISTRATIVE_STAFF'
  const [params, setParams] = useSearchParams()
  const query = readQuery(params)
  const queryKey = JSON.stringify(query)
  const [draft, setDraft] = useState({ status: query.status ?? '', startDate: query.startDate ?? '', endDate: query.endDate ?? '' })

  // O aluno carrega tudo uma vez e filtra aqui; não precisa buscar de novo a cada filtro.
  const loadKey = isStudent ? 'student' : queryKey
  const load = useCallback(
    async (signal: AbortSignal): Promise<ScheduleData> => {
      if (loadKey === 'student') return { kind: 'all', lessons: await loadStudentLessons(signal) }
      const q = JSON.parse(loadKey) as ScheduleQuery
      const own = isTeacher && user.memberId ? { memberId: user.memberId } : {}
      if (q.mode === 'agenda') {
        const lessons = await listAllLessons({ ...own, status: q.status, startDate: q.week, endDate: addDays(q.week, 5) }, signal)
        return { kind: 'all', lessons }
      }
      const page = await listLessons({ ...own, page: q.page, limit: PAGE_SIZE, status: q.status, startDate: q.startDate, endDate: q.endDate }, signal)
      return { kind: 'page', page }
    },
    [loadKey, isTeacher, user.memberId],
  )
  const { data, last, loading, error, reload } = useLoad(load)
  const current = data ?? last

  const loadTeachers = useCallback((signal: AbortSignal) => (isManager ? listAllActiveTeachers(signal) : Promise.resolve([])), [isManager])
  const teachers = useLoad(loadTeachers)
  const teacherName = useMemo(() => new Map((teachers.data ?? []).map((t) => [t.memberId.toLowerCase(), t.fullName])), [teachers.data])

  const view = useMemo(() => {
    if (!current) return null
    if (current.kind === 'page') return { rows: current.page.data, meta: current.page.meta }
    const filtered = current.lessons.filter((l) => {
      if (query.status && l.status !== query.status) return false
      if (query.mode === 'agenda') return l.scheduledFor >= query.week && l.scheduledFor <= addDays(query.week, 5)
      return (!query.startDate || l.scheduledFor >= query.startDate) && (!query.endDate || l.scheduledFor <= query.endDate)
    })
    if (query.mode === 'agenda') return { rows: filtered, meta: null }
    return {
      rows: filtered.slice((query.page - 1) * PAGE_SIZE, query.page * PAGE_SIZE),
      meta: { page: query.page, limit: PAGE_SIZE, total: filtered.length },
    }
  }, [current, query.status, query.mode, query.week, query.startDate, query.endDate, query.page])

  const [details, setDetails] = useState<LessonListItem | null>(null)
  const [teachTarget, setTeachTarget] = useState<LessonListItem | null>(null)
  const [cancelTarget, setCancelTarget] = useState<{ lesson: LessonListItem; key: string } | null>(null)
  const today = todayIso()

  const canExecute = (lesson: LessonListItem) =>
    user.role === 'COORDINATOR' || (isTeacher && !!user.memberId && lesson.memberId.toLowerCase() === user.memberId.toLowerCase())

  const setParam = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    setParams(next)
  }

  const actionsFor = (lesson: LessonListItem, inDialog = false) => {
    const executable = canExecute(lesson)
    const isFuture = lesson.scheduledFor > today
    return (
      <>
        {!inDialog && (
          <Button variant="ghost" icon={<Eye size={16} aria-hidden="true" />} onClick={() => setDetails(lesson)}>
            {isStudent ? 'Ver aula e materiais' : 'Detalhes'}
          </Button>
        )}
        {executable && lesson.status === 'SCHEDULED' && (
          <>
            <Button
              variant="ghost"
              className="text-danger"
              icon={<Ban size={16} aria-hidden="true" />}
              onClick={() => {
                setDetails(null)
                setCancelTarget({ lesson, key: newIdempotencyKey() })
              }}
            >
              Cancelar aula
            </Button>
            <Button
              icon={<CheckCircle2 size={16} aria-hidden="true" />}
              disabled={isFuture}
              title={isFuture ? 'Disponível a partir do dia da aula.' : undefined}
              onClick={() => {
                setDetails(null)
                setTeachTarget(lesson)
              }}
            >
              Marcar como ministrada
            </Button>
          </>
        )}
        {executable && lesson.status === 'TAUGHT' && (
          <Button icon={<ClipboardCheck size={16} aria-hidden="true" />} onClick={() => navigate(`/aulas/${lesson.lessonId}/frequencia`, { state: { from: `${location.pathname}${location.search}` } })}>
            Fazer chamada
          </Button>
        )}
      </>
    )
  }

  const modeButton = (mode: 'lista' | 'agenda', label: string, Icon: typeof List) => (
    <Button
      variant={query.mode === mode ? 'primary' : 'secondary'}
      aria-pressed={query.mode === mode}
      icon={<Icon size={16} aria-hidden="true" />}
      onClick={() => setParam({ modo: mode === 'lista' ? null : 'agenda', page: null })}
    >
      {label}
    </Button>
  )

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Cronograma de Aulas"
        actions={
          <div role="group" aria-label="Modo de exibição" className="flex gap-2">
            {modeButton('lista', 'Lista', List)}
            {modeButton('agenda', 'Agenda', CalendarDays)}
          </div>
        }
      />

      <FilterBar
        onSubmit={() =>
          setParam({
            situacao: draft.status || null,
            de: query.mode === 'lista' ? draft.startDate || null : null,
            ate: query.mode === 'lista' ? draft.endDate || null : null,
            page: null,
          })
        }
        onClear={() => {
          setDraft({ status: '', startDate: '', endDate: '' })
          setParam({ situacao: null, de: null, ate: null, page: null })
        }}
      >
        <Select
          label="Situação"
          placeholder="Todas"
          options={LESSON_STATUS_OPTIONS}
          value={draft.status}
          onChange={(e) => setDraft((d) => ({ ...d, status: e.target.value }))}
          className="min-w-44"
        />
        {query.mode === 'lista' && (
          <>
            <TextField label="De" type="date" value={draft.startDate} onChange={(e) => setDraft((d) => ({ ...d, startDate: e.target.value }))} className="min-w-44" />
            <TextField label="Até" type="date" value={draft.endDate} onChange={(e) => setDraft((d) => ({ ...d, endDate: e.target.value }))} className="min-w-44" />
          </>
        )}
      </FilterBar>

      {query.mode === 'agenda' && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Button variant="secondary" aria-label="Semana anterior" icon={<ChevronLeft size={16} aria-hidden="true" />} onClick={() => setParam({ semana: addDays(query.week, -7) })} />
            <Button variant="secondary" onClick={() => setParam({ semana: null })}>
              Esta semana
            </Button>
            <Button variant="secondary" aria-label="Próxima semana" icon={<ChevronRight size={16} aria-hidden="true" />} onClick={() => setParam({ semana: addDays(query.week, 7) })} />
          </div>
          <p className="text-body font-medium" aria-live="polite">
            Semana de {formatShortDate(query.week)} a {formatShortDate(addDays(query.week, 5))}
          </p>
        </div>
      )}

      {error ? (
        <ErrorState message={error.message} correlationId={error.correlationId} onRetry={reload} />
      ) : !view || (loading && !current) ? (
        <div className="rounded-card border border-border p-8 text-center text-text-muted">Carregando aulas…</div>
      ) : query.mode === 'agenda' ? (
        <>
          <WeekAgenda weekStart={query.week} lessons={view.rows} onSelect={setDetails} />
          {view.rows.length === 0 && <p className="text-center text-body text-text-muted">Nenhuma aula nesta semana.</p>}
        </>
      ) : view.rows.length === 0 ? (
        <EmptyState title="Nenhuma aula encontrada">Não há aulas para os filtros selecionados.</EmptyState>
      ) : (
        <section className="flex flex-col gap-3" aria-label="Aulas" aria-busy={loading || undefined}>
          {view.rows.map((lesson) => (
            <LessonCard
              key={lesson.lessonId}
              lesson={lesson}
              subtitle={isManager && teacherName.get(lesson.memberId.toLowerCase()) ? `Professor: ${teacherName.get(lesson.memberId.toLowerCase())}` : undefined}
              actions={actionsFor(lesson)}
            />
          ))}
        </section>
      )}

      {!error && view?.meta && (
        <Pagination meta={view.meta} onPageChange={(next) => setParam({ page: next > 1 ? String(next) : null })} />
      )}

      {details && (
        <LessonDetailsDialog
          lesson={details}
          canManageMaterials={canExecute(details)}
          actions={actionsFor(details, true)}
          onClose={() => setDetails(null)}
          onChanged={reload}
        />
      )}

      {teachTarget && (
        <TeachLessonDialog
          lesson={teachTarget}
          onClose={() => setTeachTarget(null)}
          onDone={reload}
        />
      )}

      <ConfirmDialog
        open={cancelTarget !== null}
        title="Cancelar aula"
        description={
          cancelTarget
            ? `${cancelTarget.lesson.subjectName ?? 'Aula'} de ${formatLessonDate(cancelTarget.lesson.scheduledFor)}. A aula continua no cronograma como cancelada.`
            : undefined
        }
        confirmLabel="Cancelar aula"
        tone="danger"
        reason={{ label: 'Motivo', required: true, maxLength: 1000, hint: 'Os alunos veem a aula como cancelada.' }}
        onClose={() => setCancelTarget(null)}
        onConfirm={async (reason) => {
          if (!cancelTarget) return
          await cancelLesson(cancelTarget.lesson.lessonId, reason, cancelTarget.key)
          toast.show('Aula cancelada.')
          setCancelTarget(null)
          reload()
        }}
      />
    </div>
  )
}
