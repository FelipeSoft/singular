import { useState, type FormEvent } from 'react'
import { Link2, UserPlus } from 'lucide-react'
import { z } from 'zod'
import { linkUserToMember, rolesWithoutAccount, type MemberAffiliationType, type MemberListItem } from '../../api/people'
import { createUser, passwordSchema } from '../../api/users'
import { ApiError } from '../../api/client'
import { useIdempotencyKey } from '../../api/useIdempotencyKey'
import { Button } from '../../design-system/Button'
import { Dialog } from '../../design-system/Dialog'
import { InfoBox } from '../../design-system/InfoBox'
import { Select } from '../../design-system/Select'
import { StatusBadge } from '../../design-system/StatusBadge'
import { TextField } from '../../design-system/TextField'
import { apiFieldErrors, errorMessage, zodFieldErrors, type FieldErrors } from '../../design-system/form-errors'
import { AFFILIATION_LABELS, MEMBER_STATUS } from './labels'

const schema = z
  .object({
    email: z.string().trim().email('Informe um e-mail válido.').max(255),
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
  // Uma conta por vínculo (ADR-035): cada conta tem e-mail próprio; a senha pode se repetir.
  const availableRoles = rolesWithoutAccount(member)
  const [role, setRole] = useState<MemberAffiliationType | undefined>(availableRoles[0])
  const [values, setValues] = useState({
    email: member.accounts.length === 0 ? member.email : '',
    password: '',
    confirm: '',
  })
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
    if (!role) return

    setErrors({})
    setBusy(true)
    const payload = {
      email: parsed.data.email,
      plainPassword: parsed.data.password,
      role,
    }
    try {
      const user = await createUser(payload, createIdempotency.keyFor(payload))
      setCreatedUser({ userId: user.userId, email: user.email })
      await linkAccount(user)
    } catch (error) {
      if (error instanceof ApiError && error.code === 'VALIDATION_ERROR') {
        const fieldErrors = apiFieldErrors(error, {
          email: 'Informe um e-mail válido.',
          plainPassword: 'A senha não atende à política: 8 a 128 caracteres, com letra e número ou símbolo.',
        })
        setErrors({
          ...(fieldErrors.email && { email: fieldErrors.email }),
          ...(fieldErrors.plainPassword && { password: fieldErrors.plainPassword }),
        })
      } else {
        const detail = errorMessage(error)
        setFailure(
          error instanceof ApiError && error.code === 'IAM_EMAIL_ALREADY_IN_USE'
            ? `${detail} Cada vínculo precisa de um e-mail diferente. Se esta conta já existe, escolha “Vincular conta existente”.`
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
      description="Cria uma conta de acesso para um vínculo desta pessoa e, em seguida, faz o vínculo. Cada vínculo tem a própria conta, com e-mail próprio."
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
          <p className="text-caption">{member.memberAffiliationTypes.map((type) => AFFILIATION_LABELS[type]).join(', ')}</p>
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
          {availableRoles.length > 1 ? (
            <Select
              label="Vínculo da conta"
              value={role ?? ''}
              onChange={(event) => setRole(event.target.value as MemberAffiliationType)}
              options={availableRoles.map((value) => ({ value, label: AFFILIATION_LABELS[value] }))}
            />
          ) : (
            <TextField label="Vínculo da conta" value={role ? AFFILIATION_LABELS[role] : ''} readOnly />
          )}
          <TextField
            label="E-mail da conta"
            type="email"
            autoComplete="off"
            value={values.email}
            onChange={set('email')}
            error={errors.email}
            hint={
              member.accounts.length > 0
                ? `Use um e-mail diferente dos das outras contas desta pessoa. É com ele que ela entrará como ${role ? AFFILIATION_LABELS[role] : 'este vínculo'}.`
                : 'É com este e-mail que a pessoa entrará no sistema.'
            }
          />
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
