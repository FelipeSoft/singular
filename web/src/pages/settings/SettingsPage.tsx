import { useState, type FormEvent } from 'react'
import { KeyRound } from 'lucide-react'
import { z } from 'zod'
import { ApiError } from '../../api/client'
import { passwordSchema, updateCredentials } from '../../api/users'
import { useIdempotencyKey } from '../../api/useIdempotencyKey'
import { Button } from '../../design-system/Button'
import { InfoBox } from '../../design-system/InfoBox'
import { PageHeader } from '../../design-system/PageHeader'
import { TextField } from '../../design-system/TextField'
import { apiFieldErrors, errorMessage, zodFieldErrors, type FieldErrors } from '../../design-system/form-errors'
import { useToast } from '../../design-system/toast-context'
import { ROLE_LABELS } from '../../session/roles'
import { useCurrentUser } from '../../session/session-context'

const schema = z
  .object({
    currentPassword: z.string().min(1, 'Informe a senha atual.'),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, { path: ['confirmPassword'], message: 'As senhas não conferem.' })
  .refine((v) => v.newPassword !== v.currentPassword, { path: ['newPassword'], message: 'A nova senha precisa ser diferente da atual.' })

const EMPTY = { currentPassword: '', newPassword: '', confirmPassword: '' }

/**
 * Minha conta (`/configuracoes`, spec 05 §5.5.5): troca a própria senha com
 * `PATCH /api/v1/users/:userId/credentials`, informando a senha atual.
 */
export function SettingsPage() {
  const user = useCurrentUser()
  const toast = useToast()
  const idempotency = useIdempotencyKey()
  const [values, setValues] = useState(EMPTY)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<{ message: string; correlationId: string | null } | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const set = (field: keyof typeof EMPTY) => (event: React.ChangeEvent<HTMLInputElement>) => setValues((v) => ({ ...v, [field]: event.target.value }))

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setFormError(null)
    const parsed = schema.safeParse(values)
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error))
      return
    }
    setErrors({})
    setSubmitting(true)
    const payload = { currentPassword: parsed.data.currentPassword, newPassword: parsed.data.newPassword }
    try {
      await updateCredentials(user.userId, payload, idempotency.keyFor(payload))
      idempotency.reset()
      setValues(EMPTY)
      toast.show('Senha alterada. A nova senha vale a partir do próximo login.')
    } catch (error) {
      if (error instanceof ApiError && error.code === 'INVALID_CREDENTIALS') {
        setErrors({ currentPassword: 'Senha atual incorreta.' })
      } else if (error instanceof ApiError && error.code === 'VALIDATION_ERROR') {
        setErrors(apiFieldErrors(error, { newPassword: 'A senha não atende à política: 8 a 128 caracteres, com letra e número ou símbolo.' }))
      } else {
        setFormError({ message: errorMessage(error), correlationId: error instanceof ApiError && error.retryable ? error.correlationId : null })
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <PageHeader title="Configurações" trail={['Minha conta']} />

      <section aria-labelledby="account-data" className="flex flex-col gap-4 rounded-card border border-border p-25">
        <h2 id="account-data" className="text-section-title font-semibold">
          Dados da conta
        </h2>
        <div className="grid gap-4 md:grid-cols-3">
          <TextField label="Nome" value={user.fullName ?? 'Sem cadastro de pessoa vinculado'} readOnly />
          <TextField label="E-mail" value={user.email} readOnly />
          <TextField label="Perfil" value={ROLE_LABELS[user.role]} readOnly />
        </div>
      </section>

      <section aria-labelledby="change-password" className="flex flex-col gap-5 rounded-card border border-border p-25">
        <div className="flex items-center gap-2">
          <KeyRound size={18} aria-hidden="true" className="text-icon" />
          <h2 id="change-password" className="text-section-title font-semibold">
            Alterar senha
          </h2>
        </div>
        <InfoBox title="Como funciona">
          A nova senha precisa ter de 8 a 128 caracteres, com ao menos uma letra e um número ou símbolo. Ela passa a valer no próximo login; a sessão atual continua aberta.
        </InfoBox>
        {formError && (
          <InfoBox tone="danger" role="alert">
            {formError.message}
            {formError.correlationId && <span className="block text-caption">Código para o suporte: {formError.correlationId}</span>}
          </InfoBox>
        )}
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          <div className="grid gap-4 md:grid-cols-3">
            <TextField label="Senha atual" revealable autoComplete="current-password" value={values.currentPassword} onChange={set('currentPassword')} error={errors.currentPassword} />
            <TextField label="Nova senha" revealable autoComplete="new-password" value={values.newPassword} onChange={set('newPassword')} error={errors.newPassword} />
            <TextField label="Confirmar nova senha" revealable autoComplete="new-password" value={values.confirmPassword} onChange={set('confirmPassword')} error={errors.confirmPassword} />
          </div>
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => { setValues(EMPTY); setErrors({}); setFormError(null) }} disabled={submitting}>
              Cancelar
            </Button>
            <Button type="submit" loading={submitting}>
              Salvar
            </Button>
          </div>
        </form>
      </section>
    </>
  )
}
