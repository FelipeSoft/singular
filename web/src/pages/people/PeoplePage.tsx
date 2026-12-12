import { useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Ban, Link2, Pencil, RotateCcw, UserPlus } from 'lucide-react'
import { z } from 'zod'
import { ApiError } from '../../api/client'
import {
  changeMemberAffiliations,
  getMember,
  inactivateMember,
  listMembers,
  memberAffiliationTypeSchema,
  memberStatusSchema,
  reactivateMember,
  registerMember,
  rolesWithoutAccount,
  updateMember,
  type ListMembersQuery,
  type Member,
  type MemberAffiliationType,
  type MemberListItem,
  type RegisterMemberInput,
  type UpdateMemberInput,
} from '../../api/people'
import type { Paginated } from '../../api/pagination'
import { useIdempotencyKey } from '../../api/useIdempotencyKey'
import { Button } from '../../design-system/Button'
import { Dialog } from '../../design-system/Dialog'
import { FilterBar } from '../../design-system/FilterBar'
import { IconButton } from '../../design-system/IconButton'
import { InfoBox } from '../../design-system/InfoBox'
import { PageHeader } from '../../design-system/PageHeader'
import { Pagination } from '../../design-system/Pagination'
import { Select } from '../../design-system/Select'
import { EmptyState, ErrorState } from '../../design-system/States'
import { StatusBadge } from '../../design-system/StatusBadge'
import { Table, type Column } from '../../design-system/Table'
import { TextField } from '../../design-system/TextField'
import { apiFieldErrors, zodFieldErrors, type FieldErrors } from '../../design-system/form-errors'
import { useToast } from '../../design-system/toast-context'
import { AFFILIATION_LABELS, MEMBER_STATUS } from './labels'
import { useCurrentUser } from '../../session/session-context'
import { canManageRole } from '../users/labels'
import { LinkExistingAccountDialog } from './LinkExistingAccountDialog'
import { CreateAndLinkAccountDialog } from './CreateAndLinkAccountDialog'

const PAGE_SIZE = 20

function readQuery(params: URLSearchParams): ListMembersQuery {
  const page = Number(params.get('page'))
  const affiliation = memberAffiliationTypeSchema.safeParse(params.get('vinculo'))
  const status = memberStatusSchema.safeParse(params.get('status'))
  const search = params.get('busca')?.trim()
  return {
    page: Number.isInteger(page) && page > 0 ? page : 1,
    limit: PAGE_SIZE,
    ...(affiliation.success && { memberAffiliationType: affiliation.data }),
    ...(status.success && { status: status.data }),
    ...(search && { search }),
  }
}

type LoadResult = { requestKey: string } & ({ page: Paginated<MemberListItem>; error?: never } | { error: ApiError; page?: never })
type MemberStatusAction = 'inactivate' | 'reactivate'

const EMPTY_FORM = {
  fullName: '',
  cpf: '',
  cnpj: '',
  memberAffiliationTypes: ['STUDENT'] as MemberAffiliationType[],
  phoneCountryCode: '55',
  phoneAreaCode: '',
  phoneNumber: '',
  email: '',
  addressStreet: '',
  addressNumber: '',
  addressComplement: '',
  addressNeighborhood: '',
  addressCity: '',
  addressState: '',
  addressZipCode: '',
  addressCountry: 'Brasil',
}

const memberFormSchema = z.object({
  fullName: z.string().trim().min(3, 'Informe ao menos 3 caracteres.').max(150, 'Use no máximo 150 caracteres.'),
  cpf: z.string().regex(/^\d{11}$/, 'Informe os 11 dígitos do CPF.'),
  cnpj: z.string().refine((value) => !value || /^\d{14}$/.test(value), 'Informe os 14 dígitos do CNPJ ou deixe o campo vazio.'),
  memberAffiliationTypes: z.array(memberAffiliationTypeSchema).min(1, 'Selecione ao menos um vínculo.'),
  phoneCountryCode: z.string().trim().min(1, 'Informe o código do país.').max(5),
  phoneAreaCode: z.string().trim().min(1, 'Informe o DDD.').max(5),
  phoneNumber: z.string().trim().min(1, 'Informe o telefone.').max(15),
  email: z.string().trim().email('Informe um e-mail válido.').max(255),
  addressStreet: z.string().trim().min(1, 'Informe a rua.').max(255),
  addressNumber: z.string().trim().min(1, 'Informe o número.').max(20),
  addressComplement: z.string().max(120),
  addressNeighborhood: z.string().trim().min(1, 'Informe o bairro.').max(120),
  addressCity: z.string().trim().min(1, 'Informe a cidade.').max(120),
  addressState: z.string().trim().min(1, 'Informe o estado.').max(50),
  addressZipCode: z.string().trim().min(1, 'Informe o CEP.').max(15),
  addressCountry: z.string().trim().min(1, 'Informe o país.').max(60),
})

type MemberFormValues = z.infer<typeof memberFormSchema>

const API_FIELD_MESSAGES: Record<string, string> = {
  fullName: 'Informe o nome completo.',
  cpf: 'O CPF informado é inválido.',
  cnpj: 'O CNPJ informado é inválido.',
  email: 'Informe um e-mail válido.',
  phoneCountryCode: 'Informe o código do país.',
  phoneAreaCode: 'Informe o DDD.',
  phoneNumber: 'Informe o telefone.',
  addressStreet: 'Informe a rua.',
  addressNumber: 'Informe o número.',
  addressComplement: 'Confira o complemento.',
  addressNeighborhood: 'Informe o bairro.',
  addressCity: 'Informe a cidade.',
  addressState: 'Informe o estado.',
  addressZipCode: 'Informe o CEP.',
  addressCountry: 'Informe o país.',
  memberAffiliationTypes: 'Selecione ao menos um vínculo válido.',
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((value, index) => value === b[index])

const affiliationList = (types: readonly MemberAffiliationType[]) => types.map((type) => AFFILIATION_LABELS[type]).join(', ')

function accountSummary(member: Pick<MemberListItem, 'accounts' | 'memberAffiliationTypes'>): string {
  if (member.accounts.length === 0) return 'Sem conta'
  if (member.accounts.length >= member.memberAffiliationTypes.length) return member.accounts.length > 1 ? 'Com contas' : 'Com conta'
  return `${member.accounts.length} de ${member.memberAffiliationTypes.length} contas`
}

function toFormValues(member: Member): MemberFormValues {
  return {
    fullName: member.fullName,
    cpf: member.cpf,
    cnpj: member.cnpj ?? '',
    memberAffiliationTypes: [...member.memberAffiliationTypes],
    phoneCountryCode: member.phoneCountryCode,
    phoneAreaCode: member.phoneAreaCode,
    phoneNumber: member.phoneNumber,
    email: member.email,
    addressStreet: member.addressStreet,
    addressNumber: member.addressNumber,
    addressComplement: member.addressComplement ?? '',
    addressNeighborhood: member.addressNeighborhood,
    addressCity: member.addressCity,
    addressState: member.addressState,
    addressZipCode: member.addressZipCode,
    addressCountry: member.addressCountry,
  }
}

function formatPhone(member: MemberListItem): string {
  const local = [member.phoneAreaCode, member.phoneNumber].filter(Boolean).join(' ')
  return local ? `+${member.phoneCountryCode} ${local}` : '—'
}

export function PeoplePage() {
  const currentUser = useCurrentUser()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const query = readQuery(params)
  const queryKey = JSON.stringify(query)
  const [filters, setFilters] = useState({
    search: query.search ?? '',
    affiliation: query.memberAffiliationType ?? '',
    status: query.status ?? '',
  })
  const [result, setResult] = useState<LoadResult | null>(null)
  const [lastPage, setLastPage] = useState<Paginated<MemberListItem> | null>(null)
  const [reloadToken, setReloadToken] = useState(0)
  const [formMemberId, setFormMemberId] = useState<string | null | undefined>(undefined)
  const [statusAction, setStatusAction] = useState<{ member: MemberListItem; action: MemberStatusAction } | null>(null)
  const [linkingMember, setLinkingMember] = useState<MemberListItem | null>(null)
  const [creatingAccountFor, setCreatingAccountFor] = useState<MemberListItem | null>(null)
  const requestKey = `${queryKey}#${reloadToken}`

  useEffect(() => {
    const controller = new AbortController()
    const key = requestKey
    const requestQuery = JSON.parse(key.slice(0, key.lastIndexOf('#'))) as ListMembersQuery
    listMembers(requestQuery, controller.signal)
      .then((page) => {
        setResult({ requestKey: key, page })
        setLastPage(page)
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setResult({
          requestKey: key,
          error: error instanceof ApiError ? error : new ApiError({ status: 0, code: 'UNEXPECTED_ERROR' }),
        })
      })
    return () => controller.abort()
  }, [requestKey])

  const loading = result?.requestKey !== requestKey
  const loadError = !loading ? result?.error : undefined
  const reload = () => setReloadToken((value) => value + 1)

  const applyFilters = () => {
    const next = new URLSearchParams()
    if (filters.search.trim()) next.set('busca', filters.search.trim())
    if (filters.affiliation) next.set('vinculo', filters.affiliation)
    if (filters.status) next.set('status', filters.status)
    setParams(next)
  }

  const clearFilters = () => {
    setFilters({ search: '', affiliation: '', status: '' })
    setParams(new URLSearchParams())
  }

  const goToPage = (page: number) => {
    const next = new URLSearchParams(params)
    next.set('page', String(page))
    setParams(next)
  }

  const columns: Column<MemberListItem>[] = [
    { key: 'name', header: 'Nome', render: (member) => <span className="font-semibold">{member.fullName}</span> },
    { key: 'cpf', header: 'CPF', render: (member) => member.cpf ?? '—' },
    { key: 'email', header: 'E-mail', render: (member) => <span className="break-all">{member.email}</span> },
    { key: 'phone', header: 'Telefone', render: formatPhone },
    { key: 'affiliation', header: 'Vínculos', render: (member) => affiliationList(member.memberAffiliationTypes) },
    {
      key: 'account',
      header: 'Contas',
      render: (member) => (
        <span title={member.accounts.map((account) => AFFILIATION_LABELS[account.role]).join(', ') || undefined}>
          {accountSummary(member)}
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (member) => <StatusBadge {...MEMBER_STATUS[member.status]} /> },
    {
      key: 'actions',
      header: 'Ações',
      className: 'whitespace-nowrap text-right',
      render: (member) => (
        <div className="flex justify-end gap-1">
          {rolesWithoutAccount(member).length > 0 &&
            member.status === 'ACTIVE' &&
            member.memberAffiliationTypes.every((type) => canManageRole(currentUser.role, type)) && (
            <>
              <Button
                variant="ghost"
                icon={<Link2 size={16} aria-hidden="true" />}
                className="px-2 text-caption"
                onClick={() => setLinkingMember(member)}
              >
                Vincular conta
              </Button>
              <Button
                variant="ghost"
                icon={<UserPlus size={16} aria-hidden="true" />}
                className="px-2 text-caption"
                onClick={() => setCreatingAccountFor(member)}
              >
                Criar conta
              </Button>
            </>
          )}
          <IconButton label={`Editar cadastro de ${member.fullName}`} onClick={() => setFormMemberId(member.memberId)}>
            <Pencil size={18} aria-hidden="true" />
          </IconButton>
          {member.status === 'ACTIVE' ? (
            <IconButton
              tone="danger"
              label={`Inativar cadastro de ${member.fullName}`}
              onClick={() => setStatusAction({ member, action: 'inactivate' })}
            >
              <Ban size={18} aria-hidden="true" />
            </IconButton>
          ) : (
            <IconButton
              label={`Reativar cadastro de ${member.fullName}`}
              onClick={() => setStatusAction({ member, action: 'reactivate' })}
            >
              <RotateCcw size={18} aria-hidden="true" />
            </IconButton>
          )}
        </div>
      ),
    },
  ]

  const page = loading ? lastPage : (result?.page ?? null)
  const outOfRange = !loading && page !== null && page.data.length === 0 && (query.page ?? 1) > 1

  return (
    <>
      <PageHeader
        title="Gestão de Pessoas"
        actions={
          <Button icon={<UserPlus size={18} aria-hidden="true" />} onClick={() => setFormMemberId(null)}>
            Cadastrar pessoa
          </Button>
        }
      />

      <FilterBar onSubmit={applyFilters} onClear={clearFilters}>
        <TextField
          className="min-w-[16rem] flex-1"
          label="Buscar"
          type="search"
          placeholder="Nome, CPF ou e-mail"
          value={filters.search}
          onChange={(event) => setFilters((current) => ({ ...current, search: event.target.value }))}
        />
        <Select
          className="w-48"
          label="Vínculo"
          placeholder="Todos"
          value={filters.affiliation}
          onChange={(event) => setFilters((current) => ({ ...current, affiliation: event.target.value }))}
          options={memberAffiliationTypeSchema.options.map((value) => ({ value, label: AFFILIATION_LABELS[value] }))}
        />
        <Select
          className="w-40"
          label="Status"
          placeholder="Todos"
          value={filters.status}
          onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))}
          options={memberStatusSchema.options.map((value) => ({ value, label: MEMBER_STATUS[value].label }))}
        />
      </FilterBar>

      {loadError ? (
        <ErrorState
          message={loadError.message}
          correlationId={loadError.retryable ? loadError.correlationId : null}
          onRetry={reload}
        />
      ) : (
        <div className="flex flex-col gap-20">
          <Table
            caption="Pessoas cadastradas"
            columns={columns}
            rows={page?.data ?? []}
            rowKey={(member) => member.memberId}
            loading={loading && !page}
            empty={
              <EmptyState title={outOfRange ? 'Esta página não tem registros' : 'Nenhuma pessoa encontrada'}>
                {outOfRange ? (
                  <Button variant="ghost" onClick={() => goToPage(1)}>
                    Voltar à página 1
                  </Button>
                ) : (
                  'Ajuste os filtros e tente de novo.'
                )}
              </EmptyState>
            }
          />
          {page && page.meta.total > 0 && <Pagination meta={page.meta} onPageChange={goToPage} />}
        </div>
      )}

      {formMemberId !== undefined && (
        <MemberFormDialog
          key={formMemberId ?? 'new'}
          memberId={formMemberId}
          onClose={() => setFormMemberId(undefined)}
          onDone={(message) => {
            setFormMemberId(undefined)
            toast.show(message)
            reload()
          }}
        />
      )}
      {statusAction && (
        <MemberStatusDialog
          key={`${statusAction.member.memberId}-${statusAction.action}`}
          member={statusAction.member}
          action={statusAction.action}
          onClose={() => setStatusAction(null)}
          onDone={(message) => {
            setStatusAction(null)
            toast.show(message)
            reload()
          }}
        />
      )}
      {linkingMember && (
        <LinkExistingAccountDialog
          key={linkingMember.memberId}
          member={linkingMember}
          onClose={() => setLinkingMember(null)}
          onDone={() => {
            setLinkingMember(null)
            toast.show(`Conta vinculada a ${linkingMember.fullName}.`)
            reload()
          }}
        />
      )}
      {creatingAccountFor && (
        <CreateAndLinkAccountDialog
          key={creatingAccountFor.memberId}
          member={creatingAccountFor}
          onClose={() => setCreatingAccountFor(null)}
          onDone={() => {
            setCreatingAccountFor(null)
            toast.show(`Conta criada e vinculada a ${creatingAccountFor.fullName}.`)
            reload()
          }}
        />
      )}
    </>
  )
}

function MemberFormDialog({ memberId, onClose, onDone }: {
  memberId: string | null
  onClose(): void
  onDone(message: string): void
}) {
  const currentUser = useCurrentUser()
  const idempotency = useIdempotencyKey()
  const affiliationsIdempotency = useIdempotencyKey()
  const [loadedMember, setLoadedMember] = useState<Member | null>(null)
  const [values, setValues] = useState<MemberFormValues>(EMPTY_FORM)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<ApiError | null>(null)
  const [loadError, setLoadError] = useState<ApiError | null>(null)
  const [loadingMember, setLoadingMember] = useState(memberId !== null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!memberId) return

    const controller = new AbortController()
    getMember(memberId, controller.signal)
      .then((member) => {
        setLoadedMember(member)
        setValues(toFormValues(member))
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setLoadError(error instanceof ApiError ? error : new ApiError({ status: 0, code: 'UNEXPECTED_ERROR' }))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingMember(false)
      })
    return () => controller.abort()
  }, [memberId, loadAttempt])

  const change = (field: keyof MemberFormValues) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const value = event.target.value
    setValues((current) => ({ ...current, [field]: value }))
    setErrors((current) => {
      const next = { ...current }
      delete next[field]
      return next
    })
  }

  const setAffiliations = (next: MemberAffiliationType[]) => {
    setValues((current) => ({ ...current, memberAffiliationTypes: next }))
    setErrors((current) => {
      const copy = { ...current }
      delete copy.memberAffiliationTypes
      return copy
    })
  }

  const accountsToRevoke = loadedMember
    ? loadedMember.accounts.filter((account) => !values.memberAffiliationTypes.includes(account.role))
    : []

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setFormError(null)
    const parsed = memberFormSchema.safeParse(values)
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error))
      return
    }

    setErrors({})
    setSubmitting(true)
    const form = parsed.data
    try {
      if (memberId) {
        const payload: UpdateMemberInput = {
          fullName: form.fullName,
          cnpj: form.cnpj || null,
          phoneCountryCode: form.phoneCountryCode,
          phoneAreaCode: form.phoneAreaCode,
          phoneNumber: form.phoneNumber,
          email: form.email,
          addressStreet: form.addressStreet,
          addressNumber: form.addressNumber,
          addressComplement: form.addressComplement || null,
          addressNeighborhood: form.addressNeighborhood,
          addressCity: form.addressCity,
          addressState: form.addressState,
          addressZipCode: form.addressZipCode,
          addressCountry: form.addressCountry,
        }
        await updateMember(memberId, payload, idempotency.keyFor({ memberId, payload }))
        const affiliationsChanged = loadedMember !== null && !sameList(loadedMember.memberAffiliationTypes, form.memberAffiliationTypes)
        if (affiliationsChanged) {
          const types = form.memberAffiliationTypes
          const result = await changeMemberAffiliations(memberId, types, affiliationsIdempotency.keyFor({ memberId, types }))
          affiliationsIdempotency.reset()
          idempotency.reset()
          onDone(
            result.revokedUserIds.length > 0
              ? `Cadastro atualizado. ${result.revokedUserIds.length === 1 ? '1 conta foi desvinculada e bloqueada' : `${result.revokedUserIds.length} contas foram desvinculadas e bloqueadas`}.`
              : 'Cadastro e vínculos da pessoa atualizados.',
          )
          return
        }
        idempotency.reset()
        onDone('Cadastro da pessoa atualizado.')
      } else {
        const payload: RegisterMemberInput = {
          fullName: form.fullName,
          cpf: form.cpf,
          cnpj: form.cnpj || null,
          phoneCountryCode: form.phoneCountryCode,
          phoneAreaCode: form.phoneAreaCode,
          phoneNumber: form.phoneNumber,
          email: form.email,
          addressStreet: form.addressStreet,
          addressNumber: form.addressNumber,
          addressComplement: form.addressComplement || null,
          addressNeighborhood: form.addressNeighborhood,
          addressCity: form.addressCity,
          addressState: form.addressState,
          addressZipCode: form.addressZipCode,
          addressCountry: form.addressCountry,
          memberAffiliationTypes: form.memberAffiliationTypes,
        }
        await registerMember(payload, idempotency.keyFor(payload))
        idempotency.reset()
        onDone('Pessoa cadastrada.')
      }
    } catch (error) {
      if (error instanceof ApiError && error.code === 'VALIDATION_ERROR') {
        const fieldErrors = apiFieldErrors(error, API_FIELD_MESSAGES)
        if (Object.keys(fieldErrors).length > 0) {
          setErrors(fieldErrors)
          return
        }
      }
      setFormError(error instanceof ApiError ? error : new ApiError({ status: 0, code: 'UNEXPECTED_ERROR' }))
    } finally {
      setSubmitting(false)
    }
  }

  const failureMessage = (error: ApiError) => (
    <>
      {error.message}
      {error.retryable && error.correlationId && <span className="block text-caption">Código para o suporte: {error.correlationId}</span>}
    </>
  )

  return (
    <Dialog
      open
      busy={submitting}
      onClose={onClose}
      title={memberId ? 'Editar cadastro da pessoa' : 'Cadastrar pessoa'}
      description={
        memberId
          ? 'Atualize os dados cadastrais e os vínculos. O CPF não pode ser alterado.'
          : 'Preencha os dados cadastrais da pessoa. Ela pode ter mais de um vínculo, por exemplo professor e aluno.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form="member-form" loading={submitting} disabled={loadingMember || Boolean(loadError)}>
            Salvar
          </Button>
        </>
      }
    >
      {loadError ? (
        <ErrorState
          message={loadError.message}
          correlationId={loadError.retryable ? loadError.correlationId : null}
          onRetry={() => {
            setLoadingMember(true)
            setLoadError(null)
            setLoadAttempt((attempt) => attempt + 1)
          }}
        />
      ) : loadingMember ? (
        <p role="status" className="text-body text-text-muted">Carregando cadastro…</p>
      ) : (
        <form id="member-form" onSubmit={submit} noValidate className="max-h-[65svh] overflow-y-auto pr-1">
          {formError && (
            <InfoBox tone="danger" role="alert">
              {failureMessage(formError)}
            </InfoBox>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              className="sm:col-span-2"
              label="Nome completo"
              value={values.fullName}
              onChange={change('fullName')}
              error={errors.fullName}
              maxLength={150}
              autoComplete="name"
            />
            <TextField
              label="CPF"
              value={values.cpf}
              onChange={change('cpf')}
              error={errors.cpf}
              hint={memberId ? 'O CPF não pode ser alterado.' : 'Informe apenas os números.'}
              readOnly={memberId !== null}
              maxLength={11}
              inputMode="numeric"
            />
            <AffiliationsField
              value={values.memberAffiliationTypes}
              onChange={setAffiliations}
              error={errors.memberAffiliationTypes}
              canManage={(type) => canManageRole(currentUser.role, type)}
              disabled={memberId !== null && loadedMember?.status === 'INACTIVE'}
              accounts={loadedMember?.accounts ?? []}
            />
            {accountsToRevoke.length > 0 && (
              <div className="sm:col-span-2">
                <InfoBox tone="warning">
                Ao salvar, {accountsToRevoke.length === 1 ? 'a conta do vínculo' : 'as contas dos vínculos'}{' '}
                {affiliationList(accountsToRevoke.map((account) => account.role))} {accountsToRevoke.length === 1 ? 'será desvinculada e bloqueada' : 'serão desvinculadas e bloqueadas'}.
                </InfoBox>
              </div>
            )}
            <TextField
              label="CNPJ (opcional)"
              value={values.cnpj}
              onChange={change('cnpj')}
              error={errors.cnpj}
              hint="Informe apenas os números."
              maxLength={14}
              inputMode="numeric"
            />
            <TextField label="E-mail" type="email" autoComplete="email" value={values.email} onChange={change('email')} error={errors.email} maxLength={255} />
            <TextField label="Código do país" value={values.phoneCountryCode} onChange={change('phoneCountryCode')} error={errors.phoneCountryCode} maxLength={5} />
            <TextField label="DDD" value={values.phoneAreaCode} onChange={change('phoneAreaCode')} error={errors.phoneAreaCode} maxLength={5} />
            <TextField className="sm:col-span-2" label="Telefone" value={values.phoneNumber} onChange={change('phoneNumber')} error={errors.phoneNumber} maxLength={15} />
            <TextField className="sm:col-span-2" label="Rua" autoComplete="street-address" value={values.addressStreet} onChange={change('addressStreet')} error={errors.addressStreet} maxLength={255} />
            <TextField label="Número" value={values.addressNumber} onChange={change('addressNumber')} error={errors.addressNumber} maxLength={20} />
            <TextField label="Complemento (opcional)" value={values.addressComplement} onChange={change('addressComplement')} error={errors.addressComplement} maxLength={120} />
            <TextField label="Bairro" value={values.addressNeighborhood} onChange={change('addressNeighborhood')} error={errors.addressNeighborhood} maxLength={120} />
            <TextField label="Cidade" value={values.addressCity} onChange={change('addressCity')} error={errors.addressCity} maxLength={120} />
            <TextField label="Estado" value={values.addressState} onChange={change('addressState')} error={errors.addressState} maxLength={50} />
            <TextField label="CEP" value={values.addressZipCode} onChange={change('addressZipCode')} error={errors.addressZipCode} maxLength={15} />
            <TextField label="País" value={values.addressCountry} onChange={change('addressCountry')} error={errors.addressCountry} maxLength={60} />
          </div>
        </form>
      )}
    </Dialog>
  )
}

/**
 * Vínculos da pessoa (ADR-035): marque um ou mais. O primeiro da lista é o principal; cada vínculo
 * pode ter a própria conta de acesso, com e-mail próprio.
 */
function AffiliationsField({ value, onChange, error, canManage, disabled, accounts }: {
  value: MemberAffiliationType[]
  onChange(next: MemberAffiliationType[]): void
  error?: string
  canManage(type: MemberAffiliationType): boolean
  disabled?: boolean
  accounts: Member['accounts']
}) {
  const toggle = (type: MemberAffiliationType) =>
    onChange(value.includes(type) ? value.filter((item) => item !== type) : [...value, type])
  const makePrimary = (type: MemberAffiliationType) => onChange([type, ...value.filter((item) => item !== type)])

  return (
    <fieldset className="flex flex-col gap-2 sm:col-span-2" aria-invalid={error ? true : undefined}>
      <legend className="mb-1.5 text-label font-medium text-text-muted">Vínculos</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {memberAffiliationTypeSchema.options.map((type) => {
          const checked = value.includes(type)
          const primary = value[0] === type
          const hasAccount = accounts.some((account) => account.role === type)
          return (
            <div
              key={type}
              className={`flex items-center gap-3 rounded-control border p-2.5 ${checked ? 'border-action bg-surface-muted' : 'border-border'}`}
            >
              <label className="flex flex-1 cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  className="accent-action"
                  checked={checked}
                  disabled={disabled || !canManage(type)}
                  onChange={() => toggle(type)}
                />
                <span className="font-medium">{AFFILIATION_LABELS[type]}</span>
              </label>
              {hasAccount && <StatusBadge label="Com conta" tone="success" />}
              {checked && primary && value.length > 1 && <StatusBadge label="Principal" tone="outline" />}
              {checked && !primary && !disabled && (
                <button type="button" className="text-caption text-action underline" onClick={() => makePrimary(type)}>
                  Tornar principal
                </button>
              )}
            </div>
          )
        })}
      </div>
      <p className="text-caption text-text-muted">
        Cada vínculo pode ter a própria conta de acesso, com um e-mail diferente (a senha pode ser a mesma). O e-mail
        usado no login define com qual vínculo a pessoa entra.
      </p>
      {error && <p className="text-caption text-danger">{error}</p>}
    </fieldset>
  )
}

function MemberStatusDialog({ member, action, onClose, onDone }: {
  member: MemberListItem
  action: MemberStatusAction
  onClose(): void
  onDone(message: string): void
}) {
  const idempotency = useIdempotencyKey()
  const [submitting, setSubmitting] = useState(false)
  const [failure, setFailure] = useState<ApiError | null>(null)
  const inactivating = action === 'inactivate'

  const confirm = async () => {
    setSubmitting(true)
    setFailure(null)
    try {
      const key = idempotency.keyFor({ memberId: member.memberId, action })
      if (inactivating) await inactivateMember(member.memberId, key)
      else await reactivateMember(member.memberId, key)
      onDone(inactivating ? 'Cadastro da pessoa inativado.' : 'Cadastro da pessoa reativado.')
    } catch (error) {
      setFailure(error instanceof ApiError ? error : new ApiError({ status: 0, code: 'UNEXPECTED_ERROR' }))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog
      open
      busy={submitting}
      onClose={onClose}
      title={inactivating ? 'Inativar pessoa' : 'Reativar pessoa'}
      description={
        <>
          Confirma {inactivating ? 'a inativação' : 'a reativação'} do cadastro de <strong className="text-text">{member.fullName}</strong>?
          {inactivating
            ? ' Todas as contas vinculadas (uma por vínculo) também serão bloqueadas.'
            : ' As contas vinculadas poderão ser restauradas conforme as regras do sistema.'}
        </>
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button variant={inactivating ? 'danger' : 'primary'} loading={submitting} onClick={confirm}>
            {inactivating ? 'Inativar cadastro' : 'Reativar cadastro'}
          </Button>
        </>
      }
    >
      {failure && (
        <InfoBox tone="danger" role="alert">
          {failure.message}
          {failure.retryable && failure.correlationId && <span className="block text-caption">Código para o suporte: {failure.correlationId}</span>}
        </InfoBox>
      )}
    </Dialog>
  )
}
