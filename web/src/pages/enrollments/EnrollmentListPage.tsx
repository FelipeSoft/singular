import { useEffect, useMemo, useState } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { Ban, Check, Plus, RotateCcw } from 'lucide-react'
import { listAllClassroomGroups, listAllCourses, type ClassroomGroup, type Course } from '../../api/academic-catalog'
import {
  activateEnrollment,
  cancelEnrollmentLockRequest,
  enrollmentStatusSchema,
  listEnrollments,
  lockEnrollment,
  requestEnrollmentLock,
  reactivateEnrollment,
  type Enrollment,
  type EnrollmentStatus,
  type ListEnrollmentsQuery,
} from '../../api/enrollments'
import { ApiError } from '../../api/client'
import { getMember } from '../../api/people'
import type { Paginated } from '../../api/pagination'
import { useIdempotencyKey } from '../../api/useIdempotencyKey'
import { Button } from '../../design-system/Button'
import { Dialog } from '../../design-system/Dialog'
import { FilterBar } from '../../design-system/FilterBar'
import { IconButton } from '../../design-system/IconButton'
import { PageHeader } from '../../design-system/PageHeader'
import { Pagination } from '../../design-system/Pagination'
import { Select } from '../../design-system/Select'
import { EmptyState, ErrorState } from '../../design-system/States'
import { StatusBadge } from '../../design-system/StatusBadge'
import { Table, type Column } from '../../design-system/Table'
import { Textarea } from '../../design-system/Textarea'
import { useToast } from '../../design-system/toast-context'
import { useCurrentUser } from '../../session/session-context'
import { StudentLookup, type StudentOption } from './StudentLookup'

const PAGE_SIZE = 20
const STATUS_LABELS: Record<EnrollmentStatus, string> = {
  PENDING: 'Pendente',
  ACTIVE: 'Ativa',
  LOCKED: 'Trancada',
  CANCELED: 'Cancelada',
  COMPLETED: 'Concluída',
  FAILED: 'Reprovada',
}
const STATUS_TONES = {
  PENDING: 'warning',
  ACTIVE: 'success',
  LOCKED: 'soft',
  CANCELED: 'danger',
  COMPLETED: 'solid',
  FAILED: 'danger',
} as const
const LOCK_REQUEST_LABELS = {
  PENDING: 'Aguardando análise',
  APPROVED: 'Aprovado',
  REJECTED: 'Reprovado',
  CANCELED: 'Cancelado',
} as const
const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'America/Sao_Paulo' })

function isManager(role: string): boolean {
  return role === 'ADMINISTRATIVE_STAFF' || role === 'COORDINATOR'
}

function readQuery(params: URLSearchParams, canFilterLockRequests: boolean): ListEnrollmentsQuery {
  const page = Number(params.get('page'))
  const status = enrollmentStatusSchema.safeParse(params.get('status'))
  const studentId = params.get('studentId')?.trim()
  const classroomGroupId = params.get('classroomGroupId')?.trim()
  return {
    page: Number.isInteger(page) && page > 0 ? page : 1,
    limit: PAGE_SIZE,
    ...(studentId && { studentId }),
    ...(classroomGroupId && { classroomGroupId }),
    ...(status.success && { status: status.data }),
    ...(canFilterLockRequests && params.get('lockRequestStatus') === 'PENDING' && { lockRequestStatus: 'PENDING' }),
  }
}

type LoadResult = { requestKey: string } & (
  | { page: Paginated<Enrollment>; error?: never }
  | { error: ApiError; page?: never }
)
type LookupData = { courses: Course[]; classroomGroups: ClassroomGroup[] }
type EnrollmentAction = 'activate' | 'lock' | 'reactivate' | 'requestLock' | 'cancelLockRequest'

function groupLabel(group: ClassroomGroup, courses: Map<string, Course>): string {
  const course = courses.get(group.courseId)?.name ?? 'Curso não localizado'
  return `${course} · ${group.academicTerm} · Turma ${group.sortKey}`
}

function toApiError(error: unknown): ApiError {
  return error instanceof ApiError
    ? error
    : new ApiError({ status: 0, code: 'UNEXPECTED_ERROR', message: 'Não foi possível carregar as matrículas.' })
}

export function EnrollmentListPage() {
  const currentUser = useCurrentUser()
  const toast = useToast()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const canManage = isManager(currentUser.role)
  const isStudent = currentUser.role === 'STUDENT'
  const query = useMemo(() => readQuery(params, canManage), [params, canManage])
  const queryKey = JSON.stringify(query)
  const [filters, setFilters] = useState({
    studentId: query.studentId ?? '',
    classroomGroupId: query.classroomGroupId ?? '',
    status: query.status ?? '',
    lockRequestStatus: query.lockRequestStatus ?? '',
  })
  const [filterStudent, setFilterStudent] = useState<StudentOption | null>(null)
  const [result, setResult] = useState<LoadResult | null>(null)
  const [lookups, setLookups] = useState<LookupData | null>(null)
  const [lookupError, setLookupError] = useState<ApiError | null>(null)
  const [reloadToken, setReloadToken] = useState(0)
  const [action, setAction] = useState<{ enrollment: Enrollment; action: EnrollmentAction } | null>(null)
  const requestKey = `${queryKey}#${reloadToken}`

  useEffect(() => {
    const controller = new AbortController()
    const key = requestKey
    listEnrollments(query, controller.signal)
      .then((page) => setResult({ requestKey: key, page }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setResult({ requestKey: key, error: toApiError(error) })
      })
    return () => controller.abort()
  }, [requestKey, query])

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([listAllCourses(controller.signal), listAllClassroomGroups(controller.signal)])
      .then(([courses, classroomGroups]) => {
        setLookups({ courses, classroomGroups })
        setLookupError(null)
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setLookupError(toApiError(error))
      })
    return () => controller.abort()
  }, [reloadToken])

  useEffect(() => {
    const studentId = query.studentId
    if (!studentId) return
    const controller = new AbortController()
    getMember(studentId, controller.signal)
      .then((member) => setFilterStudent({ memberId: member.memberId, fullName: member.fullName, email: member.email }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setFilterStudent(null)
        toast.show(toApiError(error).message, 'danger')
      })
    return () => controller.abort()
  }, [query.studentId, toast])

  const coursesById = useMemo(() => new Map((lookups?.courses ?? []).map((course) => [course.courseId, course])), [lookups])
  const groupsById = useMemo(
    () => new Map((lookups?.classroomGroups ?? []).map((group) => [group.classroomGroupId, group])),
    [lookups],
  )
  const loading = result?.requestKey !== requestKey
  const loadError = lookupError ?? (!loading ? result?.error : undefined)
  const page = result?.page
  const outOfRange = !loading && page !== undefined && page.data.length === 0 && (query.page ?? 1) > 1

  const reload = () => {
    setLookupError(null)
    setReloadToken((value) => value + 1)
  }

  const applyFilters = () => {
    const next = new URLSearchParams()
    if (filters.studentId) next.set('studentId', filters.studentId)
    if (filters.classroomGroupId) next.set('classroomGroupId', filters.classroomGroupId)
    if (filters.status) next.set('status', filters.status)
    if (canManage && filters.lockRequestStatus) next.set('lockRequestStatus', filters.lockRequestStatus)
    setParams(next)
  }

  const clearFilters = () => {
    setFilters({ studentId: '', classroomGroupId: '', status: '', lockRequestStatus: '' })
    setFilterStudent(null)
    setParams(new URLSearchParams())
  }

  const goToPage = (pageNumber: number) => {
    const next = new URLSearchParams(params)
    next.set('page', String(pageNumber))
    setParams(next)
  }

  const subjectNames = (enrollment: Enrollment): string => {
    const course = coursesById.get(enrollment.courseId)
    if (!enrollment.subjectIds.length) return '—'
    return enrollment.subjectIds
      .map((subjectId) => course?.subjects.find((subject) => subject.subjectId === subjectId)?.name ?? 'Disciplina não localizada')
      .join(', ')
  }

  const columns: Column<Enrollment>[] = [
    {
      key: 'student',
      header: 'Aluno',
      render: (enrollment) => <span className="font-semibold">{enrollment.student?.fullName ?? 'Aluno não localizado'}</span>,
    },
    {
      key: 'course',
      header: 'Curso',
      render: (enrollment) => coursesById.get(enrollment.courseId)?.name ?? 'Curso não localizado',
    },
    {
      key: 'classroom',
      header: 'Turma',
      render: (enrollment) => {
        const group = groupsById.get(enrollment.classroomGroupId)
        return group ? `${group.academicTerm} · Turma ${group.sortKey}` : 'Turma não localizada'
      },
    },
    { key: 'subjects', header: 'Disciplinas', render: subjectNames },
    {
      key: 'status',
      header: 'Situação',
      render: (enrollment) => <StatusBadge label={STATUS_LABELS[enrollment.status]} tone={STATUS_TONES[enrollment.status]} />,
    },
    {
      key: 'lockRequest',
      header: 'Pedido de trancamento',
      render: (enrollment) =>
        enrollment.lockRequest ? (
          <span className="text-caption">{LOCK_REQUEST_LABELS[enrollment.lockRequest.status]}</span>
        ) : (
          '—'
        ),
    },
    {
      key: 'createdAt',
      header: 'Criada em',
      render: (enrollment) => dateFormat.format(new Date(enrollment.createdAt)),
    },
    ...(canManage || isStudent
      ? [
          {
            key: 'actions',
            header: 'Ações',
            className: 'w-0 whitespace-nowrap text-right',
            render: (enrollment: Enrollment) => (
              <div className="flex justify-end gap-1">
                {canManage && enrollment.status === 'PENDING' && (
                  <IconButton label={`Ativar matrícula de ${enrollment.student?.fullName ?? 'aluno'}`} onClick={() => setAction({ enrollment, action: 'activate' })}>
                    <Check size={18} aria-hidden="true" />
                  </IconButton>
                )}
                {canManage && enrollment.status === 'ACTIVE' && (
                  <IconButton label={`Trancar matrícula de ${enrollment.student?.fullName ?? 'aluno'}`} tone="danger" onClick={() => setAction({ enrollment, action: 'lock' })}>
                    <Ban size={18} aria-hidden="true" />
                  </IconButton>
                )}
                {canManage && enrollment.status === 'LOCKED' && (
                  <IconButton label={`Reativar matrícula de ${enrollment.student?.fullName ?? 'aluno'}`} onClick={() => setAction({ enrollment, action: 'reactivate' })}>
                    <RotateCcw size={18} aria-hidden="true" />
                  </IconButton>
                )}
                {isStudent && enrollment.status === 'ACTIVE' && enrollment.lockRequest?.status === 'PENDING' && (
                  <Button
                    variant="ghost"
                    className="px-2 text-caption"
                    onClick={() => setAction({ enrollment, action: 'cancelLockRequest' })}
                  >
                    Desistir do pedido
                  </Button>
                )}
                {isStudent &&
                  enrollment.status === 'ACTIVE' &&
                  enrollment.lockRequest?.status !== 'PENDING' && (
                    <Button
                      variant="ghost"
                      className="px-2 text-caption"
                      onClick={() => setAction({ enrollment, action: 'requestLock' })}
                    >
                      Solicitar trancamento
                    </Button>
                  )}
              </div>
            ),
          } satisfies Column<Enrollment>,
        ]
      : []),
  ]

  return (
    <>
      <PageHeader
        title={isStudent ? 'Minhas Matrículas' : 'Registro de Matrículas'}
        actions={
          canManage ? (
            <Button icon={<Plus size={16} aria-hidden="true" />} onClick={() => navigate('/matriculas/nova')}>
              Matricular aluno
            </Button>
          ) : undefined
        }
      />

      <FilterBar onSubmit={applyFilters} onClear={clearFilters}>
        {currentUser.role !== 'STUDENT' && (
          <div className="min-w-[16rem] flex-1">
            <StudentLookup
              value={filterStudent}
              onChange={(student) => {
                setFilterStudent(student)
                setFilters((state) => ({ ...state, studentId: student?.memberId ?? '' }))
              }}
            />
          </div>
        )}
        <Select
          className="min-w-52 flex-1"
          label="Turma"
          placeholder="Todas"
          value={filters.classroomGroupId}
          onChange={(event) => setFilters((state) => ({ ...state, classroomGroupId: event.target.value }))}
          options={(lookups?.classroomGroups ?? []).map((group) => ({
            value: group.classroomGroupId,
            label: groupLabel(group, coursesById),
          }))}
        />
        <Select
          className="w-48"
          label="Situação"
          placeholder="Todas"
          value={filters.status}
          onChange={(event) => setFilters((state) => ({ ...state, status: event.target.value }))}
          options={enrollmentStatusSchema.options.map((status) => ({ value: status, label: STATUS_LABELS[status] }))}
        />
        {canManage && (
          <Select
            className="min-w-52"
            label="Pedido de trancamento"
            placeholder="Todos"
            value={filters.lockRequestStatus}
            onChange={(event) => setFilters((state) => ({ ...state, lockRequestStatus: event.target.value }))}
            options={[{ value: 'PENDING', label: 'Aguardando análise' }]}
          />
        )}
      </FilterBar>

      {loadError ? (
        <ErrorState message={loadError.message} correlationId={loadError.retryable ? loadError.correlationId : null} onRetry={reload} />
      ) : (
        <div className="flex flex-col gap-20">
          <Table
            caption="Matrículas"
            columns={columns}
            rows={page?.data ?? []}
            rowKey={(enrollment) => enrollment.enrollmentId}
            loading={loading || lookups === null}
            empty={
              <EmptyState title={outOfRange ? 'Esta página não tem registros' : 'Nenhuma matrícula encontrada'}>
                {outOfRange ? 'Volte para uma página anterior ou ajuste os filtros.' : 'As matrículas encontradas aparecerão aqui.'}
              </EmptyState>
            }
          />
          {page && <Pagination meta={page.meta} onPageChange={goToPage} />}
        </div>
      )}

      {action && (
        <EnrollmentActionDialog
          enrollment={action.enrollment}
          action={action.action}
          onClose={() => setAction(null)}
          onConflict={(error) => {
            toast.show(error.message, 'danger')
            setAction(null)
            reload()
          }}
          onComplete={(completedAction) => {
            const messages: Record<EnrollmentAction, string> = {
              activate: 'Matrícula ativada.',
              lock: 'Matrícula trancada.',
              reactivate: 'Matrícula reativada.',
              requestLock: 'Solicitação de trancamento enviada.',
              cancelLockRequest: 'Solicitação de trancamento cancelada.',
            }
            toast.show(messages[completedAction], 'success')
            setAction(null)
            reload()
          }}
        />
      )}
    </>
  )
}

function EnrollmentActionDialog({
  enrollment,
  action,
  onClose,
  onConflict,
  onComplete,
}: {
  enrollment: Enrollment
  action: EnrollmentAction
  onClose(): void
  onConflict(error: ApiError): void
  onComplete(action: EnrollmentAction): void
}) {
  const idempotency = useIdempotencyKey()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [validationError, setValidationError] = useState<string | null>(null)
  const studentName = enrollment.student?.fullName ?? 'este aluno'
  const title =
    action === 'lock'
      ? 'Trancar matrícula'
      : action === 'reactivate'
        ? 'Reativar matrícula'
        : action === 'requestLock'
          ? 'Solicitar trancamento'
          : action === 'cancelLockRequest'
            ? 'Desistir do pedido'
            : 'Ativar matrícula'
  const description =
    action === 'lock'
      ? `A matrícula de ${studentName} será trancada. O aluno deixará de ocupar a vaga nesta turma.`
      : action === 'reactivate'
        ? `A matrícula de ${studentName} voltará ao estado ativo.`
        : action === 'requestLock'
          ? 'Informe o motivo para enviar o pedido à secretaria ou à coordenação.'
          : action === 'cancelLockRequest'
            ? 'O pedido pendente será cancelado, e a matrícula continuará ativa.'
            : `A matrícula de ${studentName} passará de pendente para ativa.`

  const submit = async () => {
    const normalizedReason = reason.trim()
    if (action === 'requestLock' && (normalizedReason.length < 3 || normalizedReason.length > 500)) {
      setValidationError('Informe um motivo entre 3 e 500 caracteres.')
      return
    }
    setBusy(true)
    setError(null)
    setValidationError(null)
    try {
      if (action === 'lock') {
        await lockEnrollment(enrollment.enrollmentId, normalizedReason || null, idempotency.keyFor({ action, enrollmentId: enrollment.enrollmentId, reason: normalizedReason || null }))
      } else if (action === 'reactivate') {
        await reactivateEnrollment(enrollment.enrollmentId, idempotency.keyFor({ action, enrollmentId: enrollment.enrollmentId }))
      } else if (action === 'requestLock') {
        await requestEnrollmentLock(enrollment.enrollmentId, normalizedReason, idempotency.keyFor({ action, enrollmentId: enrollment.enrollmentId, reason: normalizedReason }))
      } else if (action === 'cancelLockRequest') {
        await cancelEnrollmentLockRequest(enrollment.enrollmentId, idempotency.keyFor({ action, enrollmentId: enrollment.enrollmentId }))
      } else {
        await activateEnrollment(enrollment.enrollmentId, idempotency.keyFor({ action, enrollmentId: enrollment.enrollmentId }))
      }
      idempotency.reset()
      onComplete(action)
    } catch (caught: unknown) {
      const apiError = toApiError(caught)
      if (action === 'requestLock' || action === 'cancelLockRequest') {
        if (
          apiError.status === 409 &&
          ['ENROLLMENT_LOCK_REQUEST_ALREADY_PENDING', 'ENROLLMENT_LOCK_REQUEST_NOT_PENDING'].includes(apiError.code)
        ) {
          onConflict(apiError)
          return
        }
      }
      setError(apiError)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      title={title}
      description={description}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button variant={action === 'lock' ? 'danger' : 'primary'} onClick={() => void submit()} loading={busy}>
            {title}
          </Button>
        </>
      }
    >
      {action === 'lock' && (
        <Textarea
          label="Motivo (opcional)"
          hint="O motivo ficará registrado no histórico da matrícula."
          value={reason}
          maxLength={500}
          onChange={(event) => setReason(event.target.value)}
        />
      )}
      {action === 'requestLock' && (
        <Textarea
          label="Motivo"
          hint="Explique o motivo do pedido (3 a 500 caracteres)."
          required
          minLength={3}
          maxLength={500}
          value={reason}
          onChange={(event) => {
            setReason(event.target.value)
            setValidationError(null)
          }}
        />
      )}
      {validationError && <p className="text-body text-danger" role="alert">{validationError}</p>}
      {error && <ErrorState message={error.message} correlationId={error.retryable ? error.correlationId : null} />}
    </Dialog>
  )
}
