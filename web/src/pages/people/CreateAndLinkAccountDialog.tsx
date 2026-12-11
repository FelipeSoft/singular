import { useState, type FormEvent } from 'react'
import { Link2, UserPlus } from 'lucide-react'
import { z } from 'zod'
import { linkUserToMember, type MemberListItem } from '../../api/people'
import { createUser, passwordSchema } from '../../api/users'
import { ApiError } from '../../api/client'
import { useIdempotencyKey } from '../../api/useIdempotencyKey'
import { Button } from '../../design-system/Button'
import { Dialog } from '../../design-system/Dialog'
import { InfoBox } from '../../design-system/InfoBox'
import { StatusBadge } from '../../design-system/StatusBadge'
import { TextField } from '../../design-system/TextField'
import { apiFieldErrors, errorMessage, zodFieldErrors, type FieldErrors } from '../../design-system/form-errors'
import { AFFILIATION_LABELS, MEMBER_STATUS } from './labels'

const schema = z
  .object({
    password: passwordSchema,
    confirm: z.string(),
  })
  .refine((value) => value.password === value.confirm, {
    path: ['confirm'],
    message: 'As senhas não conferem.',
  })

export function CreateAndLinkAccountDialog({
  member,
  onClose,
  onDone,
}: {
  member: MemberListItem
  onClose(): void
  onDone(): void
}) {
  const [values, setValues] = useState({ password: '', confirm: '' })
  const [errors, setErrors] = useState<FieldErrors>({})
  const [failure, setFailure] = useState<string | null>(null)
  const [createdUser, setCreatedUser] = useState<{ userId: string; email: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const createIdempotency = useIdempotencyKey()
  const linkIdempotency = useIdempotencyKey()

  const set = (field: keyof typeof values) => (event: React.ChangeEvent<HTMLInputElement>) => {
    setValues((current) => ({ ...current, [field]: event.target.value }))
    setErrors((current) => {
      const next = { ...current }
      delete next[field]
      return next
    })
  }

  const linkAccount = async (user: { userId: string; email: string }) => {
    try {
      await linkUserToMember(
        member.memberId,
        user.userId,
        linkIdempotency.keyFor({ memberId: member.memberId, userId: user.userId }),
      )
      onDone()
    } catch (error) {
      setFailure(`A conta ${user.email} foi criada, mas não foi vinculada. ${errorMessage(error)} Tente vincular novamente.`)
    }
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setFailure(null)
    const parsed = schema.safeParse(values)
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error))
      return
    }

    setErrors({})
    setBusy(true)
    const payload = {
      email: member.email,
      plainPassword: parsed.data.password,
      role: member.memberAffiliationType,
    }
    try {
      const user = await createUser(payload, createIdempotency.keyFor(payload))
      setCreatedUser({ userId: user.userId, email: user.email })
      await linkAccount(user)
    } catch (error) {
      if (error instanceof ApiError && error.code === 'VALIDATION_ERROR') {
        const fieldErrors = apiFieldErrors(error, {
          plainPassword: 'A senha não atende à política: 8 a 128 caracteres, com letra e número ou símbolo.',
        })
        setErrors({ password: fieldErrors.plainPassword ?? '' })
      } else {
        const detail = errorMessage(error)
        setFailure(
          error instanceof ApiError && error.code === 'IAM_EMAIL_ALREADY_IN_USE'
            ? `${detail} Se esta conta já existe, escolha “Vincular conta existente”.`
            : detail,
        )
      }
    } finally {
      setBusy(false)
    }
  }

  const retryLink = async () => {
    if (!createdUser) return
    setBusy(true)
    setFailure(null)
    await linkAccount(createdUser)
    setBusy(false)
  }

  return (
    <Dialog
      open
      busy={busy}
      onClose={onClose}
      title="Criar conta para esta pessoa"
      description="Cria uma conta de acesso com o e-mail e o perfil deste cadastro e, em seguida, faz o vínculo."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Fechar
          </Button>
          {createdUser ? (
            <Button icon={<Link2 size={16} aria-hidden="true" />} loading={busy} onClick={retryLink}>
              Tentar vincular novamente
            </Button>
          ) : (
            <Button type="submit" form="create-link-account-form" icon={<UserPlus size={16} aria-hidden="true" />} loading={busy}>
              Criar e vincular
            </Button>
          )}
        </>
      }
    >
      <div className="grid gap-3 rounded-card border border-border p-3 sm:grid-cols-2">
        <div>
          <p className="text-caption font-medium text-text-muted">Pessoa</p>
          <p className="font-medium">{member.fullName}</p>
          <p className="break-all text-caption text-text-muted">{member.email}</p>
          <p className="text-caption">{AFFILIATION_LABELS[member.memberAffiliationType]}</p>
        </div>
        <div className="flex flex-col items-start gap-2">
          <p className="text-caption font-medium text-text-muted">Cadastro</p>
          <StatusBadge {...MEMBER_STATUS[member.status]} />
        </div>
      </div>
      <InfoBox>
        Depois da criação, compartilhe a senha inicial com a pessoa por um canal seguro. O sistema não envia a senha
        automaticamente. O vínculo associa a conta a este cadastro e não pode ser desfeito por esta tela.
      </InfoBox>
      {createdUser ? (
        <InfoBox tone="success" role="status">
          Conta criada para {createdUser.email}. Se o vínculo não foi concluído, use “Tentar vincular novamente”.
        </InfoBox>
      ) : (
        <form id="create-link-account-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
          <TextField label="E-mail da conta" type="email" value={member.email} readOnly />
          <TextField label="Perfil da conta" value={AFFILIATION_LABELS[member.memberAffiliationType]} readOnly />
          <TextField
            label="Senha inicial"
            revealable
            autoComplete="new-password"
            value={values.password}
            onChange={set('password')}
            error={errors.password}
            hint="De 8 a 128 caracteres, com letra e número ou símbolo."
          />
          <TextField
            label="Confirmar senha inicial"
            revealable
            autoComplete="new-password"
            value={values.confirm}
            onChange={set('confirm')}
            error={errors.confirm}
          />
        </form>
      )}
      {failure && (
        <InfoBox tone="danger" role="alert">
          {failure}
        </InfoBox>
      )}
    </Dialog>
  )
}
