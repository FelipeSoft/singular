import { useState, type ReactNode } from 'react'
import { ApiError } from '../api/client'
import { Button } from './Button'
import { Dialog } from './Dialog'
import { InfoBox } from './InfoBox'
import { Textarea } from './Textarea'

/**
 * Confirmação de ação destrutiva ou de transição (spec 05 §5.4). Com `reason`, mostra o campo de
 * motivo no próprio diálogo. `onConfirm` lança o erro da API para ficar visível aqui.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  tone = 'primary',
  reason,
  onConfirm,
  onClose,
  children,
}: {
  open: boolean
  title: string
  description?: ReactNode
  confirmLabel: string
  tone?: 'primary' | 'danger'
  reason?: { label: string; required?: boolean; maxLength?: number; hint?: string }
  onConfirm(reason: string): Promise<void>
  onClose(): void
  children?: ReactNode
}) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldError, setFieldError] = useState<string | undefined>(undefined)

  const close = () => {
    if (busy) return
    setText('')
    setError(null)
    setFieldError(undefined)
    onClose()
  }

  const confirm = async () => {
    if (reason?.required && text.trim().length === 0) {
      setFieldError('Informe o motivo.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onConfirm(text.trim())
      setText('')
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Ocorreu um erro inesperado.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      title={title}
      description={description}
      onClose={close}
      busy={busy}
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={busy}>
            Voltar
          </Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} loading={busy} onClick={() => void confirm()}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
      {reason && (
        <Textarea
          label={reason.label}
          value={text}
          maxLength={reason.maxLength}
          hint={reason.hint}
          error={fieldError}
          onChange={(event) => {
            setText(event.target.value)
            setFieldError(undefined)
          }}
        />
      )}
      {error && (
        <InfoBox tone="danger" role="alert">
          {error}
        </InfoBox>
      )}
    </Dialog>
  )
}
