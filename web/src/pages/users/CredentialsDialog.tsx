import { useState, type FormEvent } from 'react'
import { z } from 'zod'
import { ApiError } from '../../api/client'
import type { MemberListItem } from '../../api/people'
import { passwordSchema, updateCredentials, type UpdateCredentialsInput } from '../../api/users'
import { useIdempotencyKey } from '../../api/useIdempotencyKey'
import { Button } from '../../design-system/Button'
import { Dialog } from '../../design-system/Dialog'
import { InfoBox } from '../../design-system/InfoBox'
import { TextField } from '../../design-system/TextField'
import { apiFieldErrors, errorMessage, zodFieldErrors, type FieldErrors } from '../../design-system/form-errors'

const schema = z
  .object({
    email: z.union([z.literal(''), z.string().trim().email('Informe um e-mail válido.')]),
    password: z.union([z.literal(''), passwordSchema]),
    confirm: z.string(),
  })
  .refine((v) => v.email !== '' || v.password !== '', { path: ['form'], message: 'Informe um novo e-mail, uma nova senha ou os dois.' })
  .refine((v) => v.password === '' || v.password === v.confirm, { path: ['confirm'], message: 'As senhas não conferem.' })

/** "Redefinir credenciais" de outra conta (`PATCH /api/v1/users/:userId/credentials`, sem senha atual). */
export function CredentialsDialog({ member, userId, onClose, onDone }: { member: MemberListItem; userId: string; onClose(): void; onDone(): void }) {
  const idempotency = useIdempotencyKey()
  const [values, setValues] = useState({ email: '', password: '', confirm: '' })
  const [errors, setErrors] = useState<FieldErrors>({})
  const [failure, setFailure] = useState<{ message: string; correlationId: string | null } | null>(null)
  const [busy, setBusy] = useState(false)

  const set = (field: keyof typeof values) => (event: React.ChangeEvent<HTMLInputElement>) => setValues((v) => ({ ...v, [field]: event.target.value }))

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setFailure(null)
    const parsed = schema.safeParse(values)
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error))
      return
    }
    setErrors({})
    const payload: UpdateCredentialsInput = {
      ...(parsed.data.email !== '' && { email: parsed.data.email }),
      ...(parsed.data.password !== '' && { newPassword: parsed.data.password }),
    }
    setBusy(true)
    try {
      await updateCredentials(userId, payload, idempotency.keyFor(payload))
      onDone()
    } catch (error) {
      if (error instanceof ApiError && error.code === 'VALIDATION_ERROR') {
        const fe = apiFieldErrors(error, { email: 'Informe um e-mail válido.', newPassword: 'A senha não atende à política: 8 a 128 caracteres, com letra e número ou símbolo.' })
        setErrors({ email: fe.email ?? '', password: fe.newPassword ?? '' })
      } else {
        setFailure({ message: errorMessage(error), correlationId: error instanceof ApiError && error.retryable ? error.correlationId : null })
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      busy={busy}
      onClose={onClose}
      title="Redefinir credenciais"
      description={
        <>
          Conta de <strong className="text-text">{member.fullName}</strong>. Preencha só o que vai mudar; vale a partir do próximo login.
        </>
      }
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <TextField label="Novo e-mail de acesso" type="email" autoComplete="off" placeholder="Deixe em branco para manter" value={values.email} onChange={set('email')} error={errors.email || undefined} />
        <TextField label="Nova senha" revealable autoComplete="new-password" placeholder="Deixe em branco para manter" value={values.password} onChange={set('password')} error={errors.password || undefined} hint="De 8 a 128 caracteres, com letra e número ou símbolo." />
        <TextField label="Confirmar nova senha" revealable autoComplete="new-password" value={values.confirm} onChange={set('confirm')} error={errors.confirm} />
        {errors.form && (
          <InfoBox tone="warning" role="alert">
            {errors.form}
          </InfoBox>
        )}
        {failure && (
          <InfoBox tone="danger" role="alert">
            {failure.message}
            {failure.correlationId && <span className="block text-caption">Código para o suporte: {failure.correlationId}</span>}
          </InfoBox>
        )}
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button type="submit" loading={busy}>
            Salvar
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
