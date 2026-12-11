import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { listStudentActiveEnrollmentScopes } from '../../api/enrollments'
import { ApiError } from '../../api/client'
import { listLessons, type LessonListItem, type ListLessonsQuery } from '../../api/lessons'
import type { PaginationMeta } from '../../api/pagination'
import { Button } from '../../design-system/Button'
import { FilterBar } from '../../design-system/FilterBar'
import { PageHeader } from '../../design-system/PageHeader'
import { Pagination } from '../../design-system/Pagination'
import { Select, type SelectOption } from '../../design-system/Select'
import { EmptyState, ErrorState } from '../../design-system/States'
import { StatusBadge } from '../../design-system/StatusBadge'
import { TextField } from '../../design-system/TextField'
import { useCurrentUser } from '../../session/session-context'

interface ScheduleFilters {
  status: string
  startDate: string
  endDate: string
}

const EMPTY_FILTERS: ScheduleFilters = { status: '', startDate: '', endDate: '' }
const PAGE_SIZE = 20
const STATUS_OPTIONS: SelectOption[] = [
  { value: 'SCHEDULED', label: 'Agendada' },
  { value: 'TAUGHT', label: 'Ministrada' },
  { value: 'CANCELED', label: 'Cancelada' },
]
const STATUS_META = {
  SCHEDULED: { label: 'Agendada', tone: 'soft' as const },
  TAUGHT: { label: 'Ministrada', tone: 'success' as const },
  CANCELED: { label: 'Cancelada', tone: 'danger' as const },
}

function lessonStatusFilter(value: string): ListLessonsQuery['status'] {
  if (value === 'SCHEDULED' || value === 'TAUGHT' || value === 'CANCELED') return value
  return undefined
}

function formatLessonDate(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  })
}

async function loadStudentLessons(signal: AbortSignal): Promise<LessonListItem[]> {
  const enrollments = []
  let enrollmentPage = 1
  while (true) {
    const result = await listStudentActiveEnrollmentScopes(enrollmentPage, signal)
    enrollments.push(...result.data)
    if (enrollmentPage * result.meta.limit >= result.meta.total) break
    enrollmentPage += 1
  }

  const selections = [...new Map(
    enrollments.flatMap((enrollment) =>
      enrollment.subjectIds.map((subjectId) => [
        `${enrollment.classroomGroupId.toLowerCase()}:${subjectId.toLowerCase()}`,
        { classroomGroupId: enrollment.classroomGroupId, subjectId },
      ] as const),
    ),
  ).values()]

  const lessons: LessonListItem[] = []
  for (let index = 0; index < selections.length; index += 4) {
    const batch = selections.slice(index, index + 4)
    const batchLessons = await Promise.all(batch.map(async (selection) => {
      const items: LessonListItem[] = []
      let page = 1
      while (true) {
        const result = await listLessons({
          ...selection,
          page,
          limit: 100,
        }, signal)
        items.push(...result.data)
        if (page * result.meta.limit >= result.meta.total) break
        page += 1
      }
      return items
    }))
    lessons.push(...batchLessons.flat())
  }

  return lessons.sort((a, b) =>
    a.scheduledFor.localeCompare(b.scheduledFor) ||
    a.startTime.localeCompare(b.startTime) ||
    a.lessonId.localeCompare(b.lessonId),
  )
}

export function LessonSchedulePage() {
  const user = useCurrentUser()
  const navigate = useNavigate()
  const isStudent = user.role === 'STUDENT'
  const canOpenAttendance = user.role === 'TEACHER' || user.role === 'COORDINATOR'

  const [draftFilters, setDraftFilters] = useState<ScheduleFilters>(EMPTY_FILTERS)
  const [appliedFilters, setAppliedFilters] = useState<ScheduleFilters>(EMPTY_FILTERS)
  const [page, setPage] = useState(1)
  const [studentLessons, setStudentLessons] = useState<LessonListItem[]>([])
  const [staffLessons, setStaffLessons] = useState<LessonListItem[]>([])
  const [staffMeta, setStaffMeta] = useState<PaginationMeta>({ page: 1, limit: PAGE_SIZE, total: 0 })
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<ApiError | null>(null)
  const [studentReloadToken, setStudentReloadToken] = useState(0)
  const [staffReloadToken, setStaffReloadToken] = useState(0)

  const loadStaffPage = useCallback(async (signal: AbortSignal) => {
    const query: ListLessonsQuery = {
      page,
      limit: PAGE_SIZE,
      status: lessonStatusFilter(appliedFilters.status),
      startDate: appliedFilters.startDate || undefined,
      endDate: appliedFilters.endDate || undefined,
      ...(user.role === 'TEACHER' && user.memberId ? { memberId: user.memberId } : {}),
    }
    const result = await listLessons(query, signal)
    setStaffLessons(result.data)
    setStaffMeta(result.meta)
  }, [appliedFilters, page, user.memberId, user.role])

  useEffect(() => {
    if (!isStudent) return
    const controller = new AbortController()
    void loadStudentLessons(controller.signal).then(setStudentLessons).catch((error: unknown) => {
      if (!(error instanceof Error && error.name === 'AbortError')) {
        setLoadError(error instanceof ApiError ? error : new ApiError({ status: 0, code: 'UNEXPECTED_ERROR' }))
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [isStudent, studentReloadToken])

  useEffect(() => {
    if (isStudent) return
    const controller = new AbortController()
    // The request updates view state only after the network response settles.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadStaffPage(controller.signal).catch((error: unknown) => {
      if (!(error instanceof Error && error.name === 'AbortError')) {
        setLoadError(error instanceof ApiError ? error : new ApiError({ status: 0, code: 'UNEXPECTED_ERROR' }))
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [isStudent, loadStaffPage, staffReloadToken])

  const studentRows = useMemo(() => {
    const filtered = studentLessons.filter((lesson) =>
      (!appliedFilters.status || lesson.status === appliedFilters.status) &&
      (!appliedFilters.startDate || lesson.scheduledFor >= appliedFilters.startDate) &&
      (!appliedFilters.endDate || lesson.scheduledFor <= appliedFilters.endDate),
    )
    return {
      rows: filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
      meta: { page, limit: PAGE_SIZE, total: filtered.length },
    }
  }, [appliedFilters, page, studentLessons])

  const rows = isStudent ? studentRows.rows : staffLessons
  const meta = isStudent ? studentRows.meta : staffMeta

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Cronograma de Aulas" />

      <FilterBar
        onSubmit={() => {
          setPage(1)
          setLoading(true)
          setLoadError(null)
          setAppliedFilters(draftFilters)
          if (!isStudent) setStaffReloadToken((token) => token + 1)
        }}
        onClear={() => {
          setPage(1)
          setLoading(true)
          setLoadError(null)
          setDraftFilters(EMPTY_FILTERS)
          setAppliedFilters(EMPTY_FILTERS)
          if (!isStudent) setStaffReloadToken((token) => token + 1)
        }}
      >
        <Select
          label="Situação"
          placeholder="Todas"
          options={STATUS_OPTIONS}
          value={draftFilters.status}
          onChange={(event) => setDraftFilters((filters) => ({ ...filters, status: event.target.value }))}
          className="min-w-44"
        />
        <TextField
          label="De"
          type="date"
          value={draftFilters.startDate}
          onChange={(event) => setDraftFilters((filters) => ({ ...filters, startDate: event.target.value }))}
          className="min-w-44"
        />
        <TextField
          label="Até"
          type="date"
          value={draftFilters.endDate}
          onChange={(event) => setDraftFilters((filters) => ({ ...filters, endDate: event.target.value }))}
          className="min-w-44"
        />
      </FilterBar>

      {loadError ? (
        <ErrorState
          message={loadError.message}
          correlationId={loadError.correlationId}
          onRetry={() => {
            setLoading(true)
            setLoadError(null)
            if (isStudent) setStudentReloadToken((token) => token + 1)
            else setStaffReloadToken((token) => token + 1)
          }}
        />
      ) : loading ? (
        <div className="rounded-card border border-border p-8 text-center text-text-muted">Carregando aulas…</div>
      ) : rows.length === 0 ? (
        <EmptyState title="Nenhuma aula encontrada">
          Não há aulas para os filtros selecionados.
        </EmptyState>
      ) : (
        <section className="flex flex-col gap-3" aria-label="Aulas">
          {rows.map((lesson) => {
            const status = STATUS_META[lesson.status]
            return (
              <article key={lesson.lessonId} className="flex flex-wrap items-center justify-between gap-5 rounded-card border border-border bg-background p-5">
                <div className="min-w-0 flex-1">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <h2 className="text-section-title font-semibold text-text">
                      {lesson.subjectName ?? 'Disciplina não informada'}
                    </h2>
                    <StatusBadge label={status.label} tone={status.tone} />
                  </div>
                  <p className="text-body text-text-muted">
                    {lesson.courseName ?? 'Curso não informado'}
                    {lesson.academicTerm ? ` • Turma ${lesson.academicTerm}` : ''}
                    {lesson.sortKey !== null ? ` • Período ${lesson.sortKey}` : ''}
                  </p>
                  <p className="mt-1 text-body font-medium text-text">
                    {formatLessonDate(lesson.scheduledFor)} • {lesson.startTime.slice(0, 5)}–{lesson.endTime.slice(0, 5)}
                    {lesson.room ? ` • Sala ${lesson.room}` : ''}
                  </p>
                  <p className="mt-2 line-clamp-2 text-body text-text-muted">{lesson.content}</p>
                </div>
                {canOpenAttendance && lesson.status === 'TAUGHT' && (
                  <Button
                    variant="secondary"
                    onClick={() => navigate(`/aulas/${lesson.lessonId}/frequencia`)}
                  >
                    Abrir frequência
                  </Button>
                )}
              </article>
            )
          })}
        </section>
      )}

      {!loadError && (
        <Pagination
          meta={meta}
          onPageChange={(nextPage) => {
            setLoading(true)
            setPage(nextPage)
          }}
        />
      )}
    </div>
  )
}
