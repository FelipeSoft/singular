import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ClipboardCheck } from 'lucide-react'
import { ApiError } from '../../api/client'
import { markLessonAsTaught, type LessonListItem } from '../../api/lessons'
import { useIdempotencyKey } from '../../api/useIdempotencyKey'
import { Button } from '../../design-system/Button'
import { Dialog } from '../../design-system/Dialog'
import { InfoBox } from '../../design-system/InfoBox'
import { Textarea } from '../../design-system/Textarea'
import { formatLessonDate, formatTimeRange } from '../lesson-format'

/**
 * "Marcar como ministrada" (antiga Execução de Aulas): confirma o conteúdo dado e, ao concluir,
 * oferece ir direto para a chamada, que só existe depois da aula ministrada.
 */
export function TeachLessonDialog({ lesson, onClose, onDone }: { lesson: LessonListItem; onClose(): void; onDone(): void }) {
  const navigate = useNavigate()
  const location = useLocation()
  const idempotency = useIdempotencyKey()
  const [content, setContent] = useState(lesson.content)
  const [fieldError, setFieldError] = useState<string | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<{ students: number | undefined } | null>(null)

  const submit = async () => {
    const text = content.trim()
    if (!text) {
      setFieldError('Descreva o conteúdo ministrado.')
      return
    }
    if (text.length > 4000) {
      setFieldError('Use no máximo 4000 caracteres.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const result = await markLessonAsTaught(lesson.lessonId, text, idempotency.keyFor({ id: lesson.lessonId, text }))
      setDone({ students: result.attendanceSheetCount })
      onDone()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Ocorreu um erro inesperado.')
      if (caught instanceof ApiError && caught.status === 409) onDone()
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <Dialog
        open
        title="Aula ministrada"
        onClose={onClose}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Depois
            </Button>
            <Button icon={<ClipboardCheck size={16} aria-hidden="true" />} onClick={() => navigate(`/aulas/${lesson.lessonId}/frequencia`, { state: { from: `${location.pathname}${location.search}` } })}>
              Fazer chamada agora
            </Button>
          </>
        }
      >
        <InfoBox tone="success" title="Aula registrada como ministrada.">
          {done.students !== undefined
            ? `A lista de chamada foi aberta com ${done.students} aluno(s).`
            : 'A lista de chamada já está disponível.'}
        </InfoBox>
      </Dialog>
    )
  }

  return (
    <Dialog
      open
      title="Marcar como ministrada"
      description={`${lesson.subjectName ?? 'Aula'} • ${formatLessonDate(lesson.scheduledFor)} • ${formatTimeRange(lesson.startTime, lesson.endTime)}`}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Voltar
          </Button>
          <Button loading={busy} onClick={() => void submit()}>
            Marcar como ministrada
          </Button>
        </>
      }
    >
      <Textarea
        label="Conteúdo ministrado"
        hint="Vem do plano de aula. Ajuste se o que foi dado mudou."
        rows={6}
        maxLength={4000}
        value={content}
        error={fieldError}
        onChange={(e) => {
          setContent(e.target.value)
          setFieldError(undefined)
        }}
      />
      {error && <InfoBox tone="danger" role="alert">{error}</InfoBox>}
    </Dialog>
  )
}
