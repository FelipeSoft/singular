import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Ban, KeyRound, ShieldCheck, UserPlus } from 'lucide-react'
import { ApiError } from '../../api/client'
import {
  listMembers,
  memberAffiliationTypeSchema,
  memberStatusSchema,
  type ListMembersQuery,
  type MemberListItem,
} from '../../api/people'
import type { Paginated } from '../../api/pagination'
import { Button } from '../../design-system/Button'
import { FilterBar } from '../../design-system/FilterBar'
import { IconButton } from '../../design-system/IconButton'
import { PageHeader } from '../../design-system/PageHeader'
import { Pagination } from '../../design-system/Pagination'
import { Select } from '../../design-system/Select'
import { EmptyState, ErrorState } from '../../design-system/States'
import { StatusBadge } from '../../design-system/StatusBadge'
import { Table, type Column } from '../../design-system/Table'
import { TextField } from '../../design-system/TextField'
import { useToast } from '../../design-system/toast-context'
import { useCurrentUser } from '../../session/session-context'
import { AccessDialog, type AccessAction } from './AccessDialog'
import { CreateAccountDialog } from './CreateAccountDialog'
import { CredentialsDialog } from './CredentialsDialog'
import { AFFILIATION_LABELS, MEMBER_STATUS } from './labels'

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

/** Resultado da última busca, marcado com a busca que o gerou; outra marca = carregando. */
type LoadResult = { requestKey: string } & ({ page: Paginated<MemberListItem>; error?: never } | { error: ApiError; page?: never })

/**
 * Gestão de Usuários (`/usuarios`, spec 05 §5.5.5), recorte de IAM: lista de pessoas com a coluna
 * "Conta" e as ações de conta (criar conta, redefinir credenciais, revogar e reabilitar acesso).
 */
export function UsersPage() {
  const currentUser = useCurrentUser()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const query = readQuery(params)
  const queryKey = JSON.stringify(query)

  const [filters, setFilters] = useState({ search: query.search ?? '', affiliation: query.memberAffiliationType ?? '', status: query.status ?? '' })
  const [result, setResult] = useState<LoadResult | null>(null)
  const [lastPage, setLastPage] = useState<Paginated<MemberListItem> | null>(null)
  const [reloadToken, setReloadToken] = useState(0)
  const requestKey = `${queryKey}#${reloadToken}`

  const [creating, setCreating] = useState<MemberListItem | null>(null)
  const [editing, setEditing] = useState<MemberListItem | null>(null)
  const [access, setAccess] = useState<{ member: MemberListItem; action: AccessAction } | null>(null)

  // Spec 05 §6.4: busca ao montar e a cada mudança da query string, cancelando a anterior.
  useEffect(() => {
    const controller = new AbortController()
    const key = requestKey
    listMembers(JSON.parse(key.slice(0, key.lastIndexOf('#'))) as ListMembersQuery, controller.signal)
      .then((page) => {
        setResult({ requestKey: key, page })
        setLastPage(page)
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setResult({ requestKey: key, error: error instanceof ApiError ? error : new ApiError({ status: 0, code: 'UNEXPECTED_ERROR' }) })
      })
    return () => controller.abort()
  }, [requestKey])

  const loading = result?.requestKey !== requestKey
  const loadError = !loading ? result?.error : undefined

  const reload = () => setReloadToken((n) => n + 1)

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

  /** ADR-014: a secretaria não gerencia contas de coordenadores. */
  const canManageAccount = (m: MemberListItem) => !(currentUser.role === 'ADMINISTRATIVE_STAFF' && m.memberAffiliationType === 'COORDINATOR')

  const columns: Column<MemberListItem>[] = [
    {
      key: 'name',
      header: 'Nome',
      render: (m) => <span className="font-semibold">{m.fullName}</span>,
    },
    { key: 'email', header: 'E-mail', render: (m) => <span className="break-all">{m.email}</span> },
    { key: 'affiliation', header: 'Vínculo', render: (m) => AFFILIATION_LABELS[m.memberAffiliationType] },
    { key: 'status', header: 'Status', render: (m) => <StatusBadge {...MEMBER_STATUS[m.status]} /> },
    {
      key: 'account',
      header: 'Conta',
      render: (m) =>
        m.userId ? (
          <span>Com conta</span>
        ) : canManageAccount(m) ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-text-muted">Sem conta</span>
            <Button variant="secondary" className="h-8 px-3" icon={<UserPlus size={16} aria-hidden="true" />} onClick={() => setCreating(m)} aria-label={`Criar conta para ${m.fullName}`}>
              Criar conta
            </Button>
          </div>
        ) : (
          <span className="text-text-muted">Sem conta</span>
        ),
    },
    {
      key: 'actions',
      header: 'Ações',
      className: 'w-0 whitespace-nowrap text-right',
      render: (m) =>
        m.userId && canManageAccount(m) ? (
          <div className="flex justify-end gap-1">
            <IconButton label={`Redefinir credenciais de ${m.fullName}`} onClick={() => setEditing(m)}>
              <KeyRound size={18} aria-hidden="true" />
            </IconButton>
            <IconButton label={`Reabilitar acesso de ${m.fullName}`} onClick={() => setAccess({ member: m, action: 'activate' })}>
              <ShieldCheck size={18} aria-hidden="true" />
            </IconButton>
            {m.userId !== currentUser.userId && (
              <IconButton tone="danger" label={`Revogar acesso de ${m.fullName}`} onClick={() => setAccess({ member: m, action: 'inactivate' })}>
                <Ban size={18} aria-hidden="true" />
              </IconButton>
            )}
          </div>
        ) : null,
    },
  ]

  const page = loading ? lastPage : (result?.page ?? null)
  const outOfRange = !loading && page !== null && page.data.length === 0 && (query.page ?? 1) > 1

  return (
    <>
      <PageHeader title="Gestão de Usuários" />

      <FilterBar onSubmit={applyFilters} onClear={clearFilters}>
        <TextField
          className="min-w-[16rem] flex-1"
          label="Buscar"
          type="search"
          placeholder="Nome, CPF ou e-mail"
          value={filters.search}
          onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
        />
        <Select
          className="w-48"
          label="Vínculo"
          placeholder="Todos"
          value={filters.affiliation}
          onChange={(e) => setFilters((f) => ({ ...f, affiliation: e.target.value }))}
          options={memberAffiliationTypeSchema.options.map((v) => ({ value: v, label: AFFILIATION_LABELS[v] }))}
        />
        <Select
          className="w-40"
          label="Status"
          placeholder="Todos"
          value={filters.status}
          onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
          options={memberStatusSchema.options.map((v) => ({ value: v, label: MEMBER_STATUS[v].label }))}
        />
      </FilterBar>

      {loadError ? (
        <ErrorState message={loadError.message} correlationId={loadError.retryable ? loadError.correlationId : null} onRetry={reload} />
      ) : (
        <div className="flex flex-col gap-20">
          <Table
            caption="Pessoas e contas de acesso"
            columns={columns}
            rows={page?.data ?? []}
            rowKey={(m) => m.memberId}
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

      {creating && (
        <CreateAccountDialog
          key={creating.memberId}
          member={creating}
          onClose={() => setCreating(null)}
          onDone={() => {
            setCreating(null)
            toast.show('Conta criada e vinculada.')
            reload()
          }}
        />
      )}
      {editing?.userId && (
        <CredentialsDialog
          key={editing.memberId}
          member={editing}
          userId={editing.userId}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null)
            toast.show('Credenciais atualizadas. Valem a partir do próximo login.')
          }}
        />
      )}
      {access?.member.userId && (
        <AccessDialog
          key={`${access.member.memberId}-${access.action}`}
          member={access.member}
          userId={access.member.userId}
          action={access.action}
          onClose={() => setAccess(null)}
          onDone={(message) => {
            setAccess(null)
            toast.show(message)
          }}
        />
      )}
    </>
  )
}
