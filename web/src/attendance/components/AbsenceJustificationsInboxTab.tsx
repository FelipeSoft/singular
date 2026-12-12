import { useCallback, useEffect, useState } from 'react'
import { Check, X } from 'lucide-react'
import { z } from 'zod'
import {
  approveAbsenceJustification,
  listAbsenceJustifications,
  rejectAbsenceJustification,
  type AbsenceJustificationItem,
} from '../../api/attendance'
import { ApiError } from '../../api/client'
import type { PaginationMeta } from '../../api/pagination'
import { useIdempotencyKey } from '../../api/useIdempotencyKey'
import { Button } from '../../design-system/Button'
import { Dialog } from '../../design-system/Dialog'
import { IconButton } from '../../design-system/IconButton'
import { InfoBox } from '../../design-system/InfoBox'
import { Pagination } from '../../design-system/Pagination'
import { EmptyState, ErrorState } from '../../design-system/States'
import { StatusBadge } from '../../design-system/StatusBadge'
import { Table, type Column } from '../../design-system/Table'
import { Textarea } from '../../design-system/Textarea'
import { useToast } from '../../design-system/toast-context'
import { apiFieldErrors, errorMessage, zodFieldErrors, type FieldErrors } from '../../design-system/form-errors'
import { formatDateTimeBr, JUSTIFICATION_STATUS_META } from '../attendance-labels'

const decisionFormSchema = z
  .object({
    decision: z.enum(['APPROVED', 'REJECTED']),
    response: z.string().trim(),
  })
  .superRefine((val, ctx) => {
    if (val.decision === 'REJECTED' && val.response.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['response'],
        message: 'Informe o motivo da recusa.',
      })
    }
  })

export function AbsenceJustificationsInboxTab() {
  const toast = useToast()
  const { keyFor, reset: resetIdempotency } = useIdempotencyKey()

  const [page, setPage] = useState(1)
  const [rows, setRows] = useState<AbsenceJustificationItem[]>([])
  const [meta, setMeta] = useState<PaginationMeta>({ page: 1, limit: 20, total: 0 })
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<ApiError | null>(null)

  const [activeDecision, setActiveDecision] = useState<{
    item: AbsenceJustificationItem
    decision: 'APPROVED' | 'REJECTED'
  } | null>(null)
  const [decisionResponse, setDecisionResponse] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [submitError, setSubmitError] = useState<ApiError | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const loadPending = useCallback(async (targetPage: number, signal?: AbortSignal) => {
    setLoading(true)
    setLoadError(null)
    try {
      const res = await listAbsenceJustifications({ page: targetPage, limit: 20, status: 'PENDING' }, signal)
      setRows(res.data)
      setMeta(res.meta)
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
    void loadPending(page, controller.signal)
    return () => controller.abort()
  }, [page, loadPending])

  const openDecisionDialog = (item: AbsenceJustificationItem, decision: 'APPROVED' | 'REJECTED') => {
    resetIdempotency()
    setActiveDecision({ item, decision })
    setDecisionResponse('')
    setFieldErrors({})
    setSubmitError(null)
  }

  const closeDecisionDialog = () => {
    if (submitting) return
    setActiveDecision(null)
    resetIdempotency()
  }

  const handleConfirmDecision = async () => {
    if (!activeDecision) return
    const parsed = decisionFormSchema.safeParse({
      decision: activeDecision.decision,
      response: decisionResponse,
    })
    if (!parsed.success) {
      setFieldErrors(zodFieldErrors(parsed.error))
      return
    }
    setFieldErrors({})
    setSubmitError(null)

    const idempotencyKey = keyFor({
      absenceJustificationId: activeDecision.item.absenceJustificationId,
      decision: parsed.data.decision,
      response: parsed.data.response || null,
    })

    setSubmitting(true)
    try {
      if (parsed.data.decision === 'APPROVED') {
        await approveAbsenceJustification(
          activeDecision.item.absenceJustificationId,
          { response: parsed.data.response || null },
          idempotencyKey,
        )
        toast.show('Justificativa aprovada.', 'success')
      } else {
        await rejectAbsenceJustification(
          activeDecision.item.absenceJustificationId,
          { response: parsed.data.response },
          idempotencyKey,
        )
        toast.show('Justificativa recusada.', 'success')
      }
      resetIdempotency()
      setActiveDecision(null)
      await loadPending(page)
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : new ApiError({ status: 0, code: 'UNEXPECTED_ERROR' })
      setSubmitError(apiErr)
      setFieldErrors(apiFieldErrors(apiErr))
      toast.show(errorMessage(apiErr), 'danger')
    } finally {
      setSubmitting(false)
    }
  }

  const columns: Column<AbsenceJustificationItem>[] = [
    {
      key: 'student',
      header: 'Aluno',
      render: (row) => (
        <div className="flex flex-col">
          <span className="font-medium text-text">{row.student?.fullName ?? row.memberId}</span>
          <span className="text-caption text-text-muted">Enviada em {formatDateTimeBr(row.createdAt)}</span>
        </div>
      ),
    },
    {
      key: 'lessonId',
      header: 'Aula',
      render: (row) => <span className="font-mono text-caption text-text-muted">{row.lessonId}</span>,
    },
    {
      key: 'reason',
      header: 'Motivo informado',
      render: (row) => (
        <div className="flex flex-col gap-1">
          <p className="max-w-md whitespace-pre-line text-body">{row.reason}</p>
          {row.fileId && <span className="text-caption text-text-muted">Comprovante anexado (ID: {row.fileId})</span>}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Situação',
      render: (row) => {
        const meta = JUSTIFICATION_STATUS_META[row.status]
        return <StatusBadge label={meta.label} tone={meta.tone} />
      },
    },
    {
      key: 'actions',
      header: 'Ações',
      className: 'w-28 text-right',
      render: (row) => (
        <div className="inline-flex items-center justify-end gap-1">
          <IconButton
            label={`Aprovar justificativa de ${row.student?.fullName ?? row.memberId}`}
            onClick={() => openDecisionDialog(row, 'APPROVED')}
          >
            <Check size={18} aria-hidden="true" />
          </IconButton>
          <IconButton
            tone="danger"
            label={`Recusar justificativa de ${row.student?.fullName ?? row.memberId}`}
            onClick={() => openDecisionDialog(row, 'REJECTED')}
          >
            <X size={18} aria-hidden="true" />
          </IconButton>
        </div>
      ),
    },
  ]

  if (loadError) {
    return (
      <ErrorState
        message={loadError.message}
        correlationId={loadError.correlationId}
        onRetry={() => void loadPending(page)}
      />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <Table
        caption="Justificativas de falta aguardando análise"
        columns={columns}
        rows={rows}
        rowKey={(row) => row.absenceJustificationId}
        loading={loading}
        empty={
          <EmptyState title="Nenhuma justificativa pendente">
            Todas as justificativas de falta enviadas pelos alunos já foram analisadas.
          </EmptyState>
        }
      />
      <Pagination meta={meta} onPageChange={setPage} />

      <Dialog
        open={Boolean(activeDecision)}
        onClose={closeDecisionDialog}
        busy={submitting}
        title={activeDecision?.decision === 'APPROVED' ? 'Aprovar justificativa de falta' : 'Recusar justificativa de falta'}
        description={
          activeDecision
            ? `${activeDecision.item.student?.fullName ?? activeDecision.item.memberId} • Aula ${activeDecision.item.lessonId}`
            : undefined
        }
        footer={
          <>
            <Button variant="secondary" onClick={closeDecisionDialog} disabled={submitting}>
              Cancelar
            </Button>
            <Button
              variant={activeDecision?.decision === 'REJECTED' ? 'danger' : 'primary'}
              loading={submitting}
              onClick={() => void handleConfirmDecision()}
            >
              {activeDecision?.decision === 'APPROVED' ? 'Confirmar aprovação' : 'Confirmar recusa'}
            </Button>
          </>
        }
      >
        {submitError && (
          <InfoBox tone="danger" role="alert" title="Não foi possível registrar a decisão">
            {submitError.message}
          </InfoBox>
        )}
        <Textarea
          label={activeDecision?.decision === 'REJECTED' ? 'Motivo da recusa' : 'Observação (opcional)'}
          placeholder={
            activeDecision?.decision === 'REJECTED'
              ? 'Explique ao aluno o motivo da recusa…'
              : 'Observação opcional sobre a aprovação…'
          }
          value={decisionResponse}
          disabled={submitting}
          error={fieldErrors.response}
          onChange={(e) => {
            resetIdempotency()
            setDecisionResponse(e.target.value)
          }}
        />
      </Dialog>
    </div>
  )
}