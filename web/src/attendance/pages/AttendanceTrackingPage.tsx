import { useCallback, useEffect, useState } from 'react'
import { PencilLine } from 'lucide-react'
import { z } from 'zod'
import {
  listAttendances,
  rectifyAttendance,
  type AttendanceListItem,
  type AttendanceStatus,
  type AttendanceSummary,
  type EditableAttendanceStatus,
} from '../../api/attendance'
import { ApiError } from '../../api/client'
import type { PaginationMeta } from '../../api/pagination'
import { useIdempotencyKey } from '../../api/useIdempotencyKey'
import { Button } from '../../design-system/Button'
import { Dialog } from '../../design-system/Dialog'
import { FilterBar } from '../../design-system/FilterBar'
import { IconButton } from '../../design-system/IconButton'
import { InfoBox } from '../../design-system/InfoBox'
import { PageHeader } from '../../design-system/PageHeader'
import { Pagination } from '../../design-system/Pagination'
import { Select, type SelectOption } from '../../design-system/Select'
import { EmptyState, ErrorState } from '../../design-system/States'
import { StatusBadge } from '../../design-system/StatusBadge'
import { Table, type Column } from '../../design-system/Table'
import { Textarea } from '../../design-system/Textarea'
import { useToast } from '../../design-system/toast-context'
import { apiFieldErrors, errorMessage, zodFieldErrors, type FieldErrors } from '../../design-system/form-errors'
import { useCurrentUser } from '../../session/session-context'
import { ATTENDANCE_STATUS_META, formatDateTimeBr } from '../attendance-labels'

const rectifySchema = z.object({
  status: z.enum(['PRESENT', 'ABSENT', 'PARTIAL_ABSENCE']),
  reason: z.string().trim().min(1, 'Informe o motivo da retificação.'),
})

const STATUS_FILTER_OPTIONS: SelectOption[] = [
  { value: 'PENDING', label: 'Pendente' },
  { value: 'PRESENT', label: 'Presente' },
  { value: 'ABSENT', label: 'Falta' },
  { value: 'PARTIAL_ABSENCE', label: 'Falta parcial' },
  { value: 'EXCUSED_ABSENCE', label: 'Falta justificada' },
]

const RECTIFY_STATUS_OPTIONS: SelectOption[] = [
  { value: 'PRESENT', label: 'Presente' },
  { value: 'PARTIAL_ABSENCE', label: 'Falta parcial' },
  { value: 'ABSENT', label: 'Falta' },
]

interface FiltersState {
  status: string
}

const EMPTY_FILTERS: FiltersState = { status: '' }

export function AttendanceTrackingPage({
  lessonId,
  showHeader = true,
}: {
  lessonId?: string
  showHeader?: boolean
}) {
  const user = useCurrentUser()
  const toast = useToast()
  const { keyFor, reset: resetIdempotency } = useIdempotencyKey()

  const isStudent = user.role === 'STUDENT'
  const canRectify = Boolean(lessonId) && (user.role === 'TEACHER' || user.role === 'COORDINATOR')
  const ownMemberId = isStudent ? (user.memberId ?? '') : ''

  const [draftFilters, setDraftFilters] = useState<FiltersState>(EMPTY_FILTERS)
  const [appliedFilters, setAppliedFilters] = useState<FiltersState>(EMPTY_FILTERS)
  const [page, setPage] = useState(1)

  const [rows, setRows] = useState<AttendanceListItem[]>([])
  const [summary, setSummary] = useState<AttendanceSummary | null>(null)
  const [meta, setMeta] = useState<PaginationMeta>({ page: 1, limit: 20, total: 0 })
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<ApiError | null>(null)
  const [reloadToken, setReloadToken] = useState(0)

  const [rectifyingRow, setRectifyingRow] = useState<AttendanceListItem | null>(null)
  const [rectifyStatus, setRectifyStatus] = useState<EditableAttendanceStatus>('PRESENT')
  const [rectifyReason, setRectifyReason] = useState('')
  const [rectifyFieldErrors, setRectifyFieldErrors] = useState<FieldErrors>({})
  const [rectifySubmitError, setRectifySubmitError] = useState<ApiError | null>(null)
  const [rectifying, setRectifying] = useState(false)

  const fetchAttendances = useCallback(
    async (targetPage: number, filters: FiltersState, signal?: AbortSignal) => {
      try {
        const res = await listAttendances(
          {
            page: targetPage,
            limit: 20,
            memberId: isStudent ? ownMemberId || undefined : undefined,
            lessonId,
            status: (filters.status as AttendanceStatus) || undefined,
          },
          signal,
        )
        setRows(res.data)
        setSummary(res.summary)
        setMeta(res.meta)
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setLoadError(err instanceof ApiError ? err : new ApiError({ status: 0, code: 'UNEXPECTED_ERROR' }))
        }
      } finally {
        if (!signal?.aborted) setLoading(false)
      }
    },
    [isStudent, lessonId, ownMemberId],
  )

  useEffect(() => {
    const controller = new AbortController()
    // The request updates view state only after the network response settles.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchAttendances(page, appliedFilters, controller.signal)
    return () => controller.abort()
  }, [page, appliedFilters, fetchAttendances, reloadToken])

  const openRectifyDialog = (row: AttendanceListItem) => {
    resetIdempotency()
    setRectifyingRow(row)
    setRectifyStatus(row.status === 'PRESENT' ? 'ABSENT' : 'PRESENT')
    setRectifyReason('')
    setRectifyFieldErrors({})
    setRectifySubmitError(null)
  }

  const closeRectifyDialog = () => {
    if (rectifying) return
    setRectifyingRow(null)
    resetIdempotency()
  }

  const handleConfirmRectify = async () => {
    if (!rectifyingRow) return
    const parsed = rectifySchema.safeParse({ status: rectifyStatus, reason: rectifyReason })
    if (!parsed.success) {
      setRectifyFieldErrors(zodFieldErrors(parsed.error))
      return
    }
    setRectifyFieldErrors({})
    setRectifySubmitError(null)

    const idempotencyKey = keyFor({
      attendanceId: rectifyingRow.attendanceId,
      status: parsed.data.status,
      reason: parsed.data.reason,
    })

    setRectifying(true)
    try {
      await rectifyAttendance(rectifyingRow.attendanceId, parsed.data, idempotencyKey)
      resetIdempotency()
      setRectifyingRow(null)
      toast.show('Frequência retificada com sucesso.', 'success')
      setLoading(true)
      setLoadError(null)
      await fetchAttendances(page, appliedFilters)
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : new ApiError({ status: 0, code: 'UNEXPECTED_ERROR' })
      setRectifySubmitError(apiErr)
      setRectifyFieldErrors(apiFieldErrors(apiErr))
      toast.show(errorMessage(apiErr), 'danger')
    } finally {
      setRectifying(false)
    }
  }

  const columns: Column<AttendanceListItem>[] = [
    ...(!isStudent
      ? [
          {
            key: 'student',
            header: 'Aluno',
            render: (row: AttendanceListItem) => (
              <div className="flex flex-col">
                <span className="font-medium text-text">{row.student?.fullName ?? 'Aluno não encontrado'}</span>
                {row.student?.email && <span className="text-caption text-text-muted">{row.student.email}</span>}
              </div>
            ),
          },
        ]
      : []),
    {
      key: 'recordedAt',
      header: 'Atualizado em',
      render: (row) => <span className="whitespace-nowrap">{formatDateTimeBr(row.recordedAt)}</span>,
    },
    {
      key: 'status',
      header: 'Frequência',
      render: (row) => {
        const st = ATTENDANCE_STATUS_META[row.status]
        return <StatusBadge label={st.label} tone={st.tone} />
      },
    },
    ...(canRectify
      ? [
          {
            key: 'actions',
            header: 'Ações',
            className: 'w-24 text-right',
            render: (row: AttendanceListItem) => (
              <IconButton
                label={`Retificar frequência de ${row.student?.fullName ?? 'Aluno não encontrado'}`}
                disabled={row.status === 'EXCUSED_ABSENCE'}
                onClick={() => openRectifyDialog(row)}
              >
                <PencilLine size={18} aria-hidden="true" />
              </IconButton>
            ),
          },
        ]
      : []),
  ]

  return (
    <div className="flex flex-col gap-6">
      {showHeader && (
        <PageHeader
          title={lessonId ? 'Frequência da aula' : 'Minha Frequência'}
          trail={lessonId ? ['Registros'] : undefined}
          actions={
          summary && summary.totalLessons > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge
                label={`Frequência: ${summary.attendancePercentage.toFixed(1)}%`}
                tone={summary.lowAttendanceRisk ? 'danger' : 'success'}
              />
              {summary.lowAttendanceRisk && <StatusBadge label="Risco de baixa frequência" tone="danger" />}
            </div>
          ) : undefined
          }
        />
      )}

      <FilterBar
        onSubmit={() => {
          setPage(1)
          setLoading(true)
          setLoadError(null)
          setAppliedFilters(draftFilters)
          setReloadToken((token) => token + 1)
        }}
        onClear={() => {
          setPage(1)
          setLoading(true)
          setLoadError(null)
          setDraftFilters(EMPTY_FILTERS)
          setAppliedFilters(EMPTY_FILTERS)
          setReloadToken((token) => token + 1)
        }}
      >
        <Select
          label="Situação"
          placeholder="Todas"
          options={STATUS_FILTER_OPTIONS}
          value={draftFilters.status}
          onChange={(e) => setDraftFilters((f) => ({ ...f, status: e.target.value }))}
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
            setReloadToken((token) => token + 1)
          }}
        />
      ) : (
        <>
          <Table
            caption="Registros de frequência"
            columns={columns}
            rows={rows}
            rowKey={(row) => row.attendanceId}
            loading={loading}
            empty={
              <EmptyState title="Nenhum registro de frequência encontrado">
                Tente ajustar os filtros acima ou aguarde o lançamento das chamadas.
              </EmptyState>
            }
          />
          <Pagination
            meta={meta}
            onPageChange={(nextPage) => {
              setLoading(true)
              setPage(nextPage)
            }}
          />
        </>
      )}

      <Dialog
        open={Boolean(rectifyingRow)}
        onClose={closeRectifyDialog}
        busy={rectifying}
        title="Retificar frequência"
        description={
          rectifyingRow
            ? rectifyingRow.student?.fullName ?? 'Registro de frequência'
            : undefined
        }
        footer={
          <>
            <Button variant="secondary" onClick={closeRectifyDialog} disabled={rectifying}>
              Cancelar
            </Button>
            <Button loading={rectifying} onClick={() => void handleConfirmRectify()}>
              Salvar retificação
            </Button>
          </>
        }
      >
        {rectifySubmitError && (
          <InfoBox tone="danger" role="alert" title="Erro ao retificar">
            {rectifySubmitError.message}
          </InfoBox>
        )}
        <Select
          label="Nova situação"
          options={RECTIFY_STATUS_OPTIONS}
          value={rectifyStatus}
          disabled={rectifying}
          error={rectifyFieldErrors.status}
          onChange={(e) => {
            resetIdempotency()
            setRectifyStatus(e.target.value as EditableAttendanceStatus)
          }}
        />
        <Textarea
          label="Motivo da retificação"
          placeholder="Explique o motivo da correção do lançamento…"
          value={rectifyReason}
          disabled={rectifying}
          error={rectifyFieldErrors.reason}
          onChange={(e) => {
            resetIdempotency()
            setRectifyReason(e.target.value)
          }}
        />
      </Dialog>
    </div>
  )
}