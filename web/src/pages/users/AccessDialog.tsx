import { useState } from 'react'
import { ApiError } from '../../api/client'
import { activateUser, inactivateUser, type User } from '../../api/users'
import { useIdempotencyKey } from '../../api/useIdempotencyKey'
import { Button } from '../../design-system/Button'
import { Dialog } from '../../design-system/Dialog'
import { InfoBox } from '../../design-system/InfoBox'
import { errorMessage } from '../../design-system/form-errors'

export type AccessAction = 'inactivate' | 'activate'

const TEXT: Record<AccessAction, { title: string; body: string; confirm: string; done: string }> = {
  inactivate: {
    title: 'Revogar acesso',
    body: 'A conta deixa de conseguir entrar a partir do próximo login.',
    confirm: 'Revogar acesso',
    done: 'Acesso revogado.',
  },
  activate: {
    title: 'Reabilitar acesso',
    body: 'A conta volta a conseguir entrar com a senha atual.',
    confirm: 'Reabilitar acesso',
    done: 'Acesso reabilitado.',
  },
}

/** Revogar ou reabilitar só o acesso (`PATCH /api/v1/users/:userId/inactivate|activate`), com confirmação. */
export function AccessDialog({ account, action, onClose, onDone }: {
  account: User
  action: AccessAction
  onClose(): void
  onDone(message: string): void
}) {
  const idempotency = useIdempotencyKey()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<{ message: string; correlationId: string | null } | null>(null)
  const text = TEXT[action]

  const confirm = async () => {
    const userId = account.userId
    setBusy(true)
    setFailure(null)
    try {
      const key = idempotency.keyFor({ userId, action })
      await (action === 'inactivate' ? inactivateUser(userId, key) : activateUser(userId, key))
      onDone(text.done)
    } catch (error) {
      setFailure({ message: errorMessage(error), correlationId: error instanceof ApiError && error.retryable ? error.correlationId : null })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      busy={busy}
      onClose={onClose}
      title={text.title}
      description={
        <>
          Conta de <strong className="text-text">{account.email}</strong>. {text.body}
        </>
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button variant={action === 'inactivate' ? 'danger' : 'primary'} loading={busy} onClick={confirm}>
            {text.confirm}
          </Button>
        </>
      }
    >
      {failure && (
        <InfoBox tone="danger" role="alert">
          {failure.message}
          {failure.correlationId && <span className="block text-caption">Código para o suporte: {failure.correlationId}</span>}
        </InfoBox>
      )}
    </Dialog>
  )
}
