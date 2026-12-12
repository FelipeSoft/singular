import { useState } from 'react'
import { Paperclip } from 'lucide-react'
import { getAbsenceJustificationFile } from '../api/attendance'
import { ApiError } from '../api/client'
import { Button } from '../design-system/Button'
import { StatusBadge, type BadgeStyle } from '../design-system/StatusBadge'
import { useToast } from '../design-system/toast-context'

/** Coluna "Aluno" das solicitações (spec 05 §5.4): nome em negrito, e-mail e telefone abaixo. */
export function StudentCell({ student }: { student: { fullName: string; email: string; phone?: string | null } | null }) {
  if (!student) return <span className="text-text-muted">Aluno não encontrado</span>
  return (
    <div className="flex flex-col">
      <span className="font-semibold text-text">{student.fullName}</span>
      <span className="text-caption text-text-muted">{student.email}</span>
      {student.phone && <span className="text-caption text-text-muted">{student.phone}</span>}
    </div>
  )
}

/** Abre o comprovante numa aba nova com a URL assinada (válida por poucos minutos). */
export function JustificationFileButton({ absenceJustificationId }: { absenceJustificationId: string }) {
  const toast = useToast()
  const [opening, setOpening] = useState(false)

  const open = async () => {
    // A aba abre antes da chamada para o navegador não bloquear o pop-up.
    const tab = window.open('', '_blank')
    setOpening(true)
    try {
      const file = await getAbsenceJustificationFile(absenceJustificationId)
      if (tab) tab.location.href = file.url
      else window.open(file.url, '_blank', 'noopener,noreferrer')
    } catch (caught) {
      tab?.close()
      toast.show(caught instanceof ApiError ? caught.message : 'Não foi possível abrir o comprovante.', 'danger')
    } finally {
      setOpening(false)
    }
  }

  return (
    <Button variant="secondary" className="whitespace-nowrap" loading={opening} onClick={() => void open()} icon={<Paperclip size={14} aria-hidden="true" />}>
      Ver comprovante
    </Button>
  )
}

const DECISION_META: Record<string, { label: string; tone: BadgeStyle }> = {
  PENDING: { label: 'Pendente', tone: 'outline' },
  APPROVED: { label: 'Aprovado', tone: 'success' },
  REJECTED: { label: 'Reprovado', tone: 'danger' },
  CANCELED: { label: 'Desistência', tone: 'soft' },
}

export function DecisionCell({ status, response }: { status: string; response: string | null }) {
  const meta = DECISION_META[status] ?? { label: status, tone: 'outline' as const }
  return (
    <div className="flex flex-col items-start gap-1">
      <StatusBadge label={meta.label} tone={meta.tone} />
      {response && <span className="max-w-xs text-caption text-text-muted">Parecer: {response}</span>}
    </div>
  )
}

export function ReasonCell({ reason }: { reason: string }) {
  return <p className="max-w-sm whitespace-pre-line text-body">{reason}</p>
}

