import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Ban, KeyRound, ShieldCheck, UserPlus } from 'lucide-react'
import { roleSchema } from '../../api/auth'
import { ApiError } from '../../api/client'
import type { Paginated } from '../../api/pagination'
import { listUsers, userStatusSchema, type ListUsersQuery, type User } from '../../api/users'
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
import { ACCOUNT_STATUS, canManageRole, creatableRoles, ROLE_LABELS } from './labels'

const PAGE_SIZE = 20

function readQuery(params: URLSearchParams): ListUsersQuery {
  const page = Number(params.get('page'))
  const role = roleSchema.safeParse(params.get('perfil'))
  const status = userStatusSchema.safeParse(params.get('status'))
  const search = params.get('busca')?.trim()
  return {
    page: Number.isInteger(page) && page > 0 ? page : 1,
    limit: PAGE_SIZE,
    ...(role.success && { role: role.data }),
    ...(status.success && { status: status.data }),
    ...(search && { search }),
  }
}

const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'America/Sao_Paulo' })

/** Resultado da última busca, marcado com a busca que o gerou; outra marca = carregando. */
type LoadResult = { requestKey: string } & ({ page: Paginated<User>; error?: never } | { error: ApiError; page?: never })

/**
 * Gestão de Usuários (`/usuarios`, spec 05 §5.5.5), modo provisório do recorte de IAM: enquanto o
 * People Management não existe, a tela lista as contas (`GET /api/v1/users`) e faz as operações de
 * conta, todas gravando no banco: criar, redefinir credenciais, revogar e reabilitar acesso.
 */
export function UsersPage() {
  const currentUser = useCurrentUser()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const query = readQuery(params)
  const queryKey = JSON.stringify(query)

  const [filters, setFilters] = useState({ search: query.search ?? '', role: query.role ?? '', status: query.status ?? '' })
  const [result, setResult] = useState<LoadResult | null>(null)
  const [lastPage, setLastPage] = useState<Paginated<User> | null>(null)
  const [reloadToken, setReloadToken] = useState(0)
  const requestKey = `${queryKey}#${reloadToken}`

  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<User | null>(null)
  const [access, setAccess] = useState<{ account: User; action: AccessAction } | null>(null)

  // Spec 05 §6.4: busca ao montar e a cada mudança da query string, cancelando a anterior.
  useEffect(() => {
    const controller = new AbortController()
    const key = requestKey
    listUsers(JSON.parse(key.slice(0, key.lastIndexOf('#'))) as ListUsersQuery, controller.signal)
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
    if (filters.role) next.set('perfil', filters.role)
    if (filters.status) next.set('status', filters.status)
    setParams(next)
  }

  const clearFilters = () => {
    setFilters({ search: '', role: '', status: '' })
    setParams(new URLSearchParams())
  }

  const goToPage = (page: number) => {
    const next = new URLSearchParams(params)
    next.set('page', String(page))
    setParams(next)
  }

  const columns: Column<User>[] = [
    {
      key: 'email',
      header: 'E-mail',
      render: (u) => (
        <span className="font-semibold break-all">
          {u.email}
          {u.userId === currentUser.userId && <span className="ml-2 font-normal text-text-muted">(você)</span>}
        </span>
      ),
    },
    { key: 'role', header: 'Perfil', render: (u) => ROLE_LABELS[u.role] },
    { key: 'status', header: 'Acesso', render: (u) => <StatusBadge {...ACCOUNT_STATUS[u.status]} /> },
    { key: 'createdAt', header: 'Criada em', render: (u) => dateFormat.format(new Date(u.createdAt)) },
    {
      key: 'actions',
      header: 'Ações',
      className: 'w-0 whitespace-nowrap text-right',
      // Própria conta: a troca de senha fica em Minha conta (`/configuracoes`), com a senha atual.
      render: (u) =>
        u.userId !== currentUser.userId && canManageRole(currentUser.role, u.role) ? (
          <div className="flex justify-end gap-1">
            <IconButton label={`Redefinir credenciais de ${u.email}`} onClick={() => setEditing(u)}>
              <KeyRound size={18} aria-hidden="true" />
            </IconButton>
            {u.status === 'INACTIVE' ? (
              <IconButton label={`Reabilitar acesso de ${u.email}`} onClick={() => setAccess({ account: u, action: 'activate' })}>
                <ShieldCheck size={18} aria-hidden="true" />
              </IconButton>
            ) : (
              <IconButton tone="danger" label={`Revogar acesso de ${u.email}`} onClick={() => setAccess({ account: u, action: 'inactivate' })}>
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
      <PageHeader
        title="Gestão de Usuários"
        actions={
          <Button icon={<UserPlus size={16} aria-hidden="true" />} onClick={() => setCreating(true)}>
            Criar conta
          </Button>
        }
      />

      <FilterBar onSubmit={applyFilters} onClear={clearFilters}>
        <TextField
          className="min-w-[16rem] flex-1"
          label="Buscar"
          type="search"
          placeholder="E-mail"
          value={filters.search}
          onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
        />
        <Select
          className="w-48"
          label="Perfil"
          placeholder="Todos"
          value={filters.role}
          onChange={(e) => setFilters((f) => ({ ...f, role: e.target.value }))}
          options={roleSchema.options.map((v) => ({ value: v, label: ROLE_LABELS[v] }))}
        />
        <Select
          className="w-40"
          label="Acesso"
          placeholder="Todos"
          value={filters.status}
          onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
          options={userStatusSchema.options.map((v) => ({ value: v, label: ACCOUNT_STATUS[v].label }))}
        />
      </FilterBar>

      {loadError ? (
        <ErrorState message={loadError.message} correlationId={loadError.retryable ? loadError.correlationId : null} onRetry={reload} />
      ) : (
        <div className="flex flex-col gap-20">
          <Table
            caption="Contas de acesso"
            columns={columns}
            rows={page?.data ?? []}
            rowKey={(u) => u.userId}
            loading={loading && !page}
            empty={
              <EmptyState title={outOfRange ? 'Esta página não tem registros' : 'Nenhuma conta encontrada'}>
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
          roles={creatableRoles(currentUser.role)}
          onClose={() => setCreating(false)}
          onDone={(email) => {
            setCreating(false)
            toast.show(`Conta ${email} criada.`)
            reload()
          }}
        />
      )}
      {editing && (
        <CredentialsDialog
          key={editing.userId}
          account={editing}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null)
            toast.show('Credenciais atualizadas. Valem a partir do próximo login.')
            reload()
          }}
        />
      )}
      {access && (
        <AccessDialog
          key={`${access.account.userId}-${access.action}`}
          account={access.account}
          action={access.action}
          onClose={() => setAccess(null)}
          onDone={(message) => {
            setAccess(null)
            toast.show(message)
            reload()
          }}
        />
      )}
    </>
  )
}
