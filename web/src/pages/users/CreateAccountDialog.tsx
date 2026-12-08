import { useState, type FormEvent } from 'react'
import { UserPlus } from 'lucide-react'
import { z } from 'zod'
import { ApiError, newIdempotencyKey } from '../../api/client'
import { linkUserToMember, type MemberListItem } from '../../api/people'
import { createUser, passwordSchema } from '../../api/users'
import { Button } from '../../design-system/Button'
import { Dialog } from '../../design-system/Dialog'
import { InfoBox } from '../../design-system/InfoBox'
import { TextField } from '../../design-system/TextField'
import { apiFieldErrors, errorMessage, zodFieldErrors, type FieldErrors } from '../../design-system/form-errors'
import { AFFILIATION_LABELS } from './labels'

const schema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'As senhas não conferem.' })

interface Keys {
  create: string
  link: string
}

/**
 * "Criar conta" (spec 05 §5.5.5): e-mail e perfil da pessoa, só leitura, e senha inicial.
 * 1) `POST /api/v1/users`; 2) `PATCH /api/v1/members/:memberId/link-user`, cada um com sua chave.
 * Se o passo 2 falhar, "Tentar vincular de novo" repete só ele, com a mesma chave.
 */
export function CreateAccountDialog({ member, onClose, onDone }: { member: MemberListItem; onClose(): void; onDone(): void }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [failure, setFailure] = useState<{ message: string; correlationId: string | null } | null>(null)
  const [createdUserId, setCreatedUserId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [keys, setKeys] = useState<Keys>(() => ({ create: newIdempotencyKey(), link: newIdempotencyKey() }))

  const fail = (error: unknown) =>
    setFailure({ message: errorMessage(error), correlationId: error instanceof ApiError && error.retryable ? error.correlationId : null })

  const link = async (userId: string) => {
    try {
      await linkUserToMember(member.memberId, userId, keys.link)
      onDone()
    } catch (error) {
      fail(error)
    }
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setFailure(null)
    if (createdUserId) {
      setBusy(true)
      await link(createdUserId)
      setBusy(false)
      return
    }
    const parsed = schema.safeParse({ password, confirm })
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error))
      return
    }
    setErrors({})
    setBusy(true)
    try {
      const user = await createUser({ email: member.email, plainPassword: parsed.data.password, role: member.memberAffiliationType }, keys.create)
      setCreatedUserId(user.userId)
      await link(user.userId)
    } catch (error) {
      if (error instanceof ApiError && error.code === 'VALIDATION_ERROR') {
        const fieldErrors = apiFieldErrors(error, { plainPassword: 'A senha não atende à política: 8 a 128 caracteres, com letra e número ou símbolo.' })
        setErrors({ password: fieldErrors.plainPassword ?? '' })
        if (fieldErrors.email) fail(new ApiError({ status: 400, code: 'VALIDATION_ERROR', message: 'O e-mail cadastrado da pessoa não é válido para uma conta. Corrija o cadastro e tente de novo.' }))
      } else {
        // Nova tentativa depois de mudar a senha seria outro pedido: troca a chave só quando o servidor
        // recusou de vez (4xx); em 5xx/rede a retentativa reaproveita a mesma chave.
        if (error instanceof ApiError && !error.retryable) setKeys((k) => ({ ...k, create: newIdempotencyKey() }))
        fail(error)
      }
    } finally {
      setBusy(false)
    }
  }

  const linking = createdUserId !== null

  return (
    <Dialog
      open
      busy={busy}
      onClose={onClose}
      title="Criar conta"
      description={
        <>
          Conta de acesso para <strong className="text-text">{member.fullName}</strong>.
        </>
      }
    >
      <form id="create-account" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <TextField label="E-mail" value={member.email} readOnly />
        <TextField label="Perfil" value={AFFILIATION_LABELS[member.memberAffiliationType]} readOnly />
        {!linking && (
          <>
            <TextField label="Senha inicial" revealable autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password || undefined} hint="De 8 a 128 caracteres, com letra e número ou símbolo." />
            <TextField label="Confirmar senha inicial" revealable autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={errors.confirm} />
          </>
        )}
        {linking && failure && (
          <InfoBox tone="warning" title="A conta foi criada, mas não foi vinculada à pessoa">
            Tente vincular de novo. A conta criada não se perde.
          </InfoBox>
        )}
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
            {linking ? 'Tentar vincular de novo' : 'Criar conta'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
