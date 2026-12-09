import { useState, type FormEvent } from 'react'
import { UserPlus } from 'lucide-react'
import { z } from 'zod'
import { ApiError } from '../../api/client'
import { roleSchema, type Role } from '../../api/auth'
import { createUser, passwordSchema } from '../../api/users'
import { useIdempotencyKey } from '../../api/useIdempotencyKey'
import { Button } from '../../design-system/Button'
import { Dialog } from '../../design-system/Dialog'
import { InfoBox } from '../../design-system/InfoBox'
import { Select } from '../../design-system/Select'
import { TextField } from '../../design-system/TextField'
import { apiFieldErrors, errorMessage, zodFieldErrors, type FieldErrors } from '../../design-system/form-errors'
import { ROLE_LABELS } from './labels'

const schema = z
  .object({
    email: z.string().trim().min(1, 'Informe o e-mail.').email('Informe um e-mail válido.'),
    role: roleSchema,
    password: passwordSchema,
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'As senhas não conferem.' })

/**
 * "Criar conta" (`POST /api/v1/users`, spec 05 §5.5.5, modo provisório do recorte de IAM): e-mail,
 * perfil e senha inicial. O perfil oferecido respeita a hierarquia (ADR-014). O vínculo com a pessoa
 * (`link-user`) entra quando o People Management existir.
 */
export function CreateAccountDialog({ roles, onClose, onDone }: { roles: Role[]; onClose(): void; onDone(email: string): void }) {
  const idempotency = useIdempotencyKey()
  const [values, setValues] = useState({ email: '', role: '', password: '', confirm: '' })
  const [errors, setErrors] = useState<FieldErrors>({})
  const [failure, setFailure] = useState<{ message: string; correlationId: string | null } | null>(null)
  const [busy, setBusy] = useState(false)

  const set = (field: keyof typeof values) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setValues((v) => ({ ...v, [field]: event.target.value }))

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setFailure(null)
    const parsed = schema.safeParse(values)
    if (!parsed.success) {
      const fieldErrors = zodFieldErrors(parsed.error)
      if (fieldErrors.role) fieldErrors.role = 'Escolha o perfil.'
      setErrors(fieldErrors)
      return
    }
    setErrors({})
    const payload = { email: parsed.data.email, plainPassword: parsed.data.password, role: parsed.data.role }
    setBusy(true)
    try {
      // Mesma chave enquanto os dados não mudarem: um duplo clique ou uma retentativa não cria duas contas.
      const user = await createUser(payload, idempotency.keyFor(payload))
      onDone(user.email)
    } catch (error) {
      if (error instanceof ApiError && error.code === 'VALIDATION_ERROR') {
        const fe = apiFieldErrors(error, {
          email: 'Informe um e-mail válido.',
          plainPassword: 'A senha não atende à política: 8 a 128 caracteres, com letra e número ou símbolo.',
        })
        setErrors({ email: fe.email ?? '', password: fe.plainPassword ?? '' })
      } else if (error instanceof ApiError && error.code === 'IAM_EMAIL_ALREADY_IN_USE') {
        setErrors({ email: errorMessage(error) })
      } else {
        setFailure({ message: errorMessage(error), correlationId: error instanceof ApiError && error.retryable ? error.correlationId : null })
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open busy={busy} onClose={onClose} title="Criar conta" description="Conta de acesso ao Singular. A pessoa entra com este e-mail e a senha inicial.">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <TextField label="E-mail" type="email" autoComplete="off" value={values.email} onChange={set('email')} error={errors.email || undefined} />
        <Select
          label="Perfil"
          placeholder="Selecione"
          value={values.role}
          onChange={set('role')}
          error={errors.role}
          options={roles.map((role) => ({ value: role, label: ROLE_LABELS[role] }))}
        />
        <TextField label="Senha inicial" revealable autoComplete="new-password" value={values.password} onChange={set('password')} error={errors.password || undefined} hint="De 8 a 128 caracteres, com letra e número ou símbolo." />
        <TextField label="Confirmar senha inicial" revealable autoComplete="new-password" value={values.confirm} onChange={set('confirm')} error={errors.confirm} />
        {failure && (
          <InfoBox tone="danger" role="alert">
            {failure.message}
            {failure.correlationId && <span className="block text-caption">Código para o suporte: {failure.correlationId}</span>}
          </InfoBox>
        )}
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button type="submit" loading={busy} icon={<UserPlus size={16} aria-hidden="true" />}>
            Criar conta
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
