import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Send } from 'lucide-react'
import { z } from 'zod'
import {
  listAbsenceJustifications,
  listAttendances,
  submitAbsenceJustification,
  type AbsenceJustificationItem,
  type AttendanceListItem,
} from '../../api/attendance'
import { ApiError } from '../../api/client'
import { uploadFileForPurpose, consumeUploadedFile } from '../../api/upload'
import { useIdempotencyKey } from '../../api/useIdempotencyKey'
import { Button } from '../../design-system/Button'
import { FileUpload } from '../../design-system/FileUpload'
import { InfoBox } from '../../design-system/InfoBox'
import { PageHeader } from '../../design-system/PageHeader'
import { Select, type SelectOption } from '../../design-system/Select'
import { EmptyState, ErrorState } from '../../design-system/States'
import { StatusBadge } from '../../design-system/StatusBadge'
import { Table, type Column } from '../../design-system/Table'
import { Textarea } from '../../design-system/Textarea'
import { useToast } from '../../design-system/toast-context'
import { apiFieldErrors, errorMessage, zodFieldErrors, type FieldErrors } from '../../design-system/form-errors'
import { useCurrentUser } from '../../session/session-context'
import { formatDateTimeBr, JUSTIFICATION_STATUS_META } from '../attendance-labels'

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
const ALLOWED_MIME_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png'])

const justificationFormSchema = z.object({
  attendanceId: z.string().min(1, 'Selecione a falta que deseja justificar.'),
  reason: z.string().trim().min(1, 'Descreva o motivo da ausência.'),
})

export function AbsenceJustificationPage() {
  const user = useCurrentUser()
  const toast = useToast()
  const submitKey = useIdempotencyKey()
  const uploadKey = useIdempotencyKey()

  const studentMemberId = user.memberId ?? ''

  const [absences, setAbsences] = useState<AttendanceListItem[]>([])
  const [justifications, setJustifications] = useState<AbsenceJustificationItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<ApiError | null>(null)

  const [attendanceId, setAttendanceId] = useState('')
  const [reason, setReason] = useState('')
  const [attachment, setAttachment] = useState<File | null>(null)
  const [attachmentError, setAttachmentError] = useState<string | undefined>()
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [submitError, setSubmitError] = useState<ApiError | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const loadData = useCallback(
    async (signal?: AbortSignal) => {
      if (!studentMemberId) {
        setLoading(false)
        return
      }
      setLoading(true)
      setLoadError(null)
      try {
        const [absRes, partialRes, justRes] = await Promise.all([
          listAttendances({ page: 1, limit: 100, memberId: studentMemberId, status: 'ABSENT' }, signal),
          listAttendances({ page: 1, limit: 100, memberId: studentMemberId, status: 'PARTIAL_ABSENCE' }, signal),
          listAbsenceJustifications({ page: 1, limit: 50, memberId: studentMemberId }, signal),
        ])
        setAbsences([...absRes.data, ...partialRes.data])
        setJustifications(justRes.data)
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setLoadError(err instanceof ApiError ? err : new ApiError({ status: 0, code: 'UNEXPECTED_ERROR' }))
        }
      } finally {
        if (!signal?.aborted) setLoading(false)
      }
    },
    [studentMemberId],
  )

  useEffect(() => {
    const controller = new AbortController()
    void loadData(controller.signal)
    return () => controller.abort()
  }, [loadData])

  const blockedAttendanceIds = useMemo(() => {
    const blocked = new Set<string>()
    for (const j of justifications) {
      if (j.status === 'PENDING' || j.status === 'APPROVED') {
        blocked.add(j.attendanceId)
      }
    }
    return blocked
  }, [justifications])

  const eligibleAbsenceOptions: SelectOption[] = useMemo(
    () =>
      absences
        .filter((a) => !blockedAttendanceIds.has(a.attendanceId))
        .map((a) => ({
          value: a.attendanceId,
          label: `${a.status === 'PARTIAL_ABSENCE' ? 'Falta parcial' : 'Falta'} • Aula ${a.lessonId} (${formatDateTimeBr(
            a.recordedAt,
          )})`,
        })),
    [absences, blockedAttendanceIds],
  )

  const handleFileChange = (file: File | null) => {
    uploadKey.reset()
    submitKey.reset()
    if (!file) {
      setAttachment(null)
      setAttachmentError(undefined)
      return
    }
    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      setAttachment(null)
      setAttachmentError('Envie apenas arquivos PDF, JPG ou PNG.')
      return
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      setAttachment(null)
      setAttachmentError('O arquivo ultrapassa o limite de 10 MB.')
      return
    }
    setAttachmentError(undefined)
    setAttachment(file)
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (attachmentError) return

    const parsed = justificationFormSchema.safeParse({ attendanceId, reason })
    if (!parsed.success) {
      setFieldErrors(zodFieldErrors(parsed.error))
      return
    }
    setFieldErrors({})
    setSubmitError(null)

    setSubmitting(true)
    try {
      let fileId: string | null = null
      if (attachment) {
        const upKey = uploadKey.keyFor({
          name: attachment.name,
          size: attachment.size,
          lastModified: attachment.lastModified,
        })
        fileId = await uploadFileForPurpose(attachment, 'ABSENCE_JUSTIFICATION', upKey)
      }

      const submit = (currentFileId: string | null) =>
        submitAbsenceJustification(
          parsed.data.attendanceId,
          { reason: parsed.data.reason, fileId: currentFileId },
          submitKey.keyFor({ attendanceId: parsed.data.attendanceId, reason: parsed.data.reason, fileId: currentFileId }),
        )
      if (attachment && fileId) await consumeUploadedFile(attachment, fileId, submit)
      else await submit(null)

      submitKey.reset()
      uploadKey.reset()
      setAttendanceId('')
      setReason('')
      setAttachment(null)
      toast.show('Justificativa enviada para análise.', 'success')
      await loadData()
    } catch (err) {
      const apiErr =
        err instanceof ApiError
          ? err
          : new ApiError({ status: 0, code: 'UNEXPECTED_ERROR', message: (err as Error).message })
      setSubmitError(apiErr)
      setFieldErrors(apiFieldErrors(apiErr))
      toast.show(errorMessage(apiErr), 'danger')
    } finally {
      setSubmitting(false)
    }
  }

  const historyColumns: Column<AbsenceJustificationItem>[] = [
    {
      key: 'createdAt',
      header: 'Enviada em',
      render: (row) => <span className="whitespace-nowrap">{formatDateTimeBr(row.createdAt)}</span>,
    },
    {
      key: 'lessonId',
      header: 'Aula',
      render: (row) => <span className="font-mono text-caption text-text-muted">{row.lessonId}</span>,
    },
    {
      key: 'reason',
      header: 'Justificativa',
      render: (row) => <p className="max-w-md whitespace-pre-line text-body">{row.reason}</p>,
    },
    {
      key: 'status',
      header: 'Situação',
      render: (row) => {
        const meta = JUSTIFICATION_STATUS_META[row.status]
        return (
          <div className="flex flex-col items-start gap-1">
            <StatusBadge label={meta.label} tone={meta.tone} />
            {row.response && <span className="text-caption text-text-muted">Parecer: {row.response}</span>}
          </div>
        )
      },
    },
  ]

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Frequência" trail={['Justificar falta']} />

      <InfoBox title="Prazo para envio de justificativa">
        Você pode enviar justificativas para faltas ocorridas nos últimos <strong>7 dias</strong>. A coordenação ou a
        secretaria analisará o pedido na Caixa de Entrada.
      </InfoBox>

      {loadError ? (
        <ErrorState message={loadError.message} correlationId={loadError.correlationId} onRetry={() => void loadData()} />
      ) : (
        <>
          <form onSubmit={handleSubmit} className="flex flex-col gap-5 rounded-card border border-border p-6">
            <h2 className="text-section-title font-semibold">Nova justificativa</h2>

            {submitError && (
              <InfoBox tone="danger" role="alert" title="Não foi possível enviar a justificativa">
                {submitError.message}
              </InfoBox>
            )}

            <Select
              label="Falta a justificar"
              placeholder={
                loading
                  ? 'Carregando faltas elegíveis…'
                  : eligibleAbsenceOptions.length === 0
                    ? 'Nenhuma falta elegível encontrada'
                    : 'Selecione uma falta'
              }
              options={eligibleAbsenceOptions}
              value={attendanceId}
              disabled={loading || submitting || eligibleAbsenceOptions.length === 0}
              error={fieldErrors.attendanceId}
              onChange={(e) => {
                submitKey.reset()
                setAttendanceId(e.target.value)
              }}
            />

            <Textarea
              label="Motivo da ausência"
              placeholder="Descreva o motivo da sua falta na aula selecionada…"
              value={reason}
              disabled={submitting || eligibleAbsenceOptions.length === 0}
              error={fieldErrors.reason}
              onChange={(e) => {
                submitKey.reset()
                setReason(e.target.value)
              }}
            />

            <FileUpload
              label="Comprovante ou atestado (opcional)"
              accept=".pdf,image/jpeg,image/png"
              hint="Formatos aceitos: PDF, JPG ou PNG de até 10 MB."
              file={attachment}
              error={attachmentError}
              disabled={submitting || eligibleAbsenceOptions.length === 0}
              onFileChange={handleFileChange}
            />

            <div className="flex justify-end">
              <Button
                type="submit"
                loading={submitting}
                disabled={loading || eligibleAbsenceOptions.length === 0}
                icon={<Send size={16} aria-hidden="true" />}
              >
                Enviar justificativa
              </Button>
            </div>
          </form>

          <section className="flex flex-col gap-3">
            <h2 className="text-section-title font-semibold">Minhas justificativas enviadas</h2>
            <Table
              caption="Histórico de justificativas de falta"
              columns={historyColumns}
              rows={justifications}
              rowKey={(row) => row.absenceJustificationId}
              loading={loading}
              empty={
                <EmptyState title="Nenhuma justificativa enviada">
                  Quando você enviar uma justificativa de falta, o acompanhamento aparecerá aqui.
                </EmptyState>
              }
            />
          </section>
        </>
      )}
    </div>
  )
}