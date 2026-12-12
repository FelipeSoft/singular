import { useCallback, useEffect, useMemo, useState } from 'react'
import { CheckCheck, ClipboardCheck, Clock, UserCheck, UserX } from 'lucide-react'
import {
  listAttendances,
  recordLessonAttendances,
  type AttendanceListItem,
  type EditableAttendanceStatus,
} from '../../api/attendance'
import { ApiError } from '../../api/client'
import { useIdempotencyKey } from '../../api/useIdempotencyKey'
import { Button } from '../../design-system/Button'
import { InfoBox } from '../../design-system/InfoBox'
import { EmptyState, ErrorState } from '../../design-system/States'
import { StatusBadge } from '../../design-system/StatusBadge'
import { Table, type Column } from '../../design-system/Table'
import { useToast } from '../../design-system/toast-context'
import { errorMessage } from '../../design-system/form-errors'
import { ATTENDANCE_STATUS_META } from '../attendance-labels'

/**
 * Chamada da aula: registra a frequência dos alunos ainda `PENDING`. Quem já tem frequência
 * registrada só muda por retificação (com motivo), na guia Registros.
 */
export function AttendanceRollCallPage({ lessonId, onOpenRecords }: { lessonId: string; onOpenRecords?: () => void }) {
  const toast = useToast()
  const { keyFor, reset: resetIdempotency } = useIdempotencyKey()

  const [entries, setEntries] = useState<AttendanceListItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<ApiError | null>(null)

  const [draftMarks, setDraftMarks] = useState<Record<string, EditableAttendanceStatus>>({})
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<ApiError | null>(null)

  const loadLessonEntries = useCallback(async (targetLessonId: string, signal?: AbortSignal) => {
    try {
      const res = await listAttendances({ page: 1, limit: 100, lessonId: targetLessonId }, signal)
      setEntries(res.data)
      const initial: Record<string, EditableAttendanceStatus> = {}
      for (const item of res.data) {
        if (item.status === 'PENDING') initial[item.memberId] = 'PRESENT'
      }
      setDraftMarks(initial)
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setLoadError(err instanceof ApiError ? err : new ApiError({ status: 0, code: 'UNEXPECTED_ERROR' }))
      }
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    // The request updates view state only after the network response settles.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadLessonEntries(lessonId, controller.signal)
    return () => controller.abort()
  }, [lessonId, loadLessonEntries])

  // A chamada só registra quem ainda está pendente; o backend recusa regravar frequência já registrada.
  const editableEntries = useMemo(() => entries.filter((item) => item.status === 'PENDING'), [entries])
  const alreadyRecorded = entries.length > 0 && editableEntries.length === 0

  const handleMarkAllPresent = () => {
    resetIdempotency()
    setDraftMarks((prev) => {
      const next = { ...prev }
      for (const item of editableEntries) {
        next[item.memberId] = 'PRESENT'
      }
      return next
    })
  }

  const handleToggleMark = (memberId: string, mark: EditableAttendanceStatus) => {
    resetIdempotency()
    setDraftMarks((prev) => ({ ...prev, [memberId]: mark }))
  }

  const summary = useMemo(() => {
    let present = 0
    let partial = 0
    let absent = 0
    let excused = 0
    for (const item of entries) {
      if (item.status === 'EXCUSED_ABSENCE') {
        excused++
      } else {
        const mark = item.status === 'PENDING' ? (draftMarks[item.memberId] ?? 'PRESENT') : item.status
        if (mark === 'PRESENT') present++
        else if (mark === 'PARTIAL_ABSENCE') partial++
        else absent++
      }
    }
    return { present, partial, absent, excused }
  }, [entries, draftMarks])

  const handleSaveRollCall = async () => {
    if (!lessonId || editableEntries.length === 0) return
    const records = editableEntries.map((item) => ({
      memberId: item.memberId,
      status: draftMarks[item.memberId] ?? 'PRESENT',
    }))
    const idempotencyKey = keyFor({ lessonId, records })

    setSubmitting(true)
    setSubmitError(null)
    setLoading(true)
    try {
      await recordLessonAttendances(lessonId, records, idempotencyKey)
      resetIdempotency()
      toast.show('Chamada registrada com sucesso.', 'success')
      await loadLessonEntries(lessonId)
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : new ApiError({ status: 0, code: 'UNEXPECTED_ERROR' })
      setSubmitError(apiErr)
      toast.show(errorMessage(apiErr), 'danger')
    } finally {
      setSubmitting(false)
    }
  }

  const columns: Column<AttendanceListItem>[] = [
    {
      key: 'student',
      header: 'Aluno',
      render: (row) => (
        <div className="flex flex-col">
          <span className="font-medium text-text">{row.student?.fullName ?? 'Aluno não encontrado'}</span>
          {row.student?.email && <span className="text-caption text-text-muted">{row.student.email}</span>}
        </div>
      ),
    },
    {
      key: 'currentStatus',
      header: 'Situação Atual',
      render: (row) => {
        const meta = ATTENDANCE_STATUS_META[row.status]
        return <StatusBadge label={meta.label} tone={meta.tone} />
      },
    },
    {
      key: 'rollCall',
      header: 'Marcação na Chamada',
      className: 'w-96',
      render: (row) => {
        if (row.status === 'EXCUSED_ABSENCE') {
          return <span className="text-caption text-text-muted">Falta abonada por justificativa aprovada</span>
        }
        if (row.status !== 'PENDING') {
          return <span className="text-caption text-text-muted">Já registrada. Para corrigir, use a guia Registros.</span>
        }
        const selected = draftMarks[row.memberId] ?? 'PRESENT'
        const label = row.student?.fullName ?? 'Aluno não encontrado'
        return (
          <div role="group" aria-label={`Frequência de ${label}`} className="inline-flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={selected === 'PRESENT'}
              disabled={submitting}
              onClick={() => handleToggleMark(row.memberId, 'PRESENT')}
              className={`inline-flex h-9 items-center gap-1.5 rounded-control border px-3 text-caption font-semibold transition-colors ${
                selected === 'PRESENT'
                  ? 'border-success bg-success-bg text-success'
                  : 'border-border bg-background text-text-muted hover:bg-surface-muted'
              }`}
            >
              <UserCheck size={15} aria-hidden="true" />
              Presente
            </button>
            <button
              type="button"
              aria-pressed={selected === 'PARTIAL_ABSENCE'}
              disabled={submitting}
              onClick={() => handleToggleMark(row.memberId, 'PARTIAL_ABSENCE')}
              className={`inline-flex h-9 items-center gap-1.5 rounded-control border px-3 text-caption font-semibold transition-colors ${
                selected === 'PARTIAL_ABSENCE'
                  ? 'border-warning bg-warning-bg text-warning'
                  : 'border-border bg-background text-text-muted hover:bg-surface-muted'
              }`}
            >
              <Clock size={15} aria-hidden="true" />
              Falta parcial
            </button>
            <button
              type="button"
              aria-pressed={selected === 'ABSENT'}
              disabled={submitting}
              onClick={() => handleToggleMark(row.memberId, 'ABSENT')}
              className={`inline-flex h-9 items-center gap-1.5 rounded-control border px-3 text-caption font-semibold transition-colors ${
                selected === 'ABSENT'
                  ? 'border-danger bg-danger-bg text-danger'
                  : 'border-border bg-background text-text-muted hover:bg-surface-muted'
              }`}
            >
              <UserX size={15} aria-hidden="true" />
              Falta
            </button>
          </div>
        )
      },
    },
  ]

  return (
    <div className="flex flex-col gap-4">
      {entries.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge label={`Presentes: ${summary.present}`} tone="success" />
          {summary.partial > 0 && <StatusBadge label={`Parciais: ${summary.partial}`} tone="warning" />}
          <StatusBadge label={`Faltas: ${summary.absent}`} tone="danger" />
          {summary.excused > 0 && <StatusBadge label={`Justificadas: ${summary.excused}`} tone="warning" />}
        </div>
      )}
      {loadError ? (
        <ErrorState
          message={loadError.message}
          correlationId={loadError.correlationId}
          onRetry={() => {
            setLoading(true)
            setLoadError(null)
            setSubmitError(null)
            void loadLessonEntries(lessonId)
          }}
        />
      ) : (
        <section className="flex flex-col gap-4 rounded-card border border-border p-5">
          {editableEntries.length > 0 && (
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={submitting}
                onClick={handleMarkAllPresent}
                icon={<CheckCheck size={16} aria-hidden="true" />}
              >
                Marcar todos como presentes
              </Button>
              <Button
                type="button"
                loading={submitting}
                onClick={() => void handleSaveRollCall()}
                icon={<ClipboardCheck size={16} aria-hidden="true" />}
              >
                Salvar chamada
              </Button>
            </div>
          )}

          {alreadyRecorded && (
            <InfoBox title="Chamada já registrada">
              <p>Para corrigir a frequência de um aluno, use a guia Registros e informe o motivo da retificação.</p>
              {onOpenRecords && (
                <div className="mt-2">
                  <Button type="button" variant="secondary" onClick={onOpenRecords}>
                    Abrir Registros
                  </Button>
                </div>
              )}
            </InfoBox>
          )}

          {submitError && (
            <InfoBox tone="danger" role="alert" title="Não foi possível salvar a chamada">
              <p>{submitError.message}</p>
              {submitError.retryable && (
                <div className="mt-2">
                  <Button type="button" variant="secondary" onClick={() => void handleSaveRollCall()}>
                    Tentar de novo
                  </Button>
                </div>
              )}
            </InfoBox>
          )}

          <Table
            caption="Lista de alunos da aula para chamada"
            columns={columns}
            rows={entries}
            rowKey={(row) => row.attendanceId}
            loading={loading}
            empty={
              <EmptyState title="Nenhum registro de frequência encontrado para esta aula">
                Verifique se a aula foi marcada como ministrada e se possui alunos matriculados.
              </EmptyState>
            }
          />
        </section>
      )}
    </div>
  )
}