import { useEffect, useState, type FormEvent } from 'react'
import { Link2 } from 'lucide-react'
import { ApiError } from '../../api/client'
import { listLinkableUsers, linkUserToMember, type LinkableUser, type MemberListItem } from '../../api/people'
import { useIdempotencyKey } from '../../api/useIdempotencyKey'
import { Button } from '../../design-system/Button'
import { Dialog } from '../../design-system/Dialog'
import { EmptyState, ErrorState } from '../../design-system/States'
import { StatusBadge } from '../../design-system/StatusBadge'
import { TextField } from '../../design-system/TextField'
import { errorMessage } from '../../design-system/form-errors'
import { InfoBox } from '../../design-system/InfoBox'
import { Pagination } from '../../design-system/Pagination'
import { AFFILIATION_LABELS, MEMBER_STATUS } from './labels'

const PAGE_SIZE = 20

type LoadResult = { requestKey: string } & (
  | { page: Awaited<ReturnType<typeof listLinkableUsers>>; error?: never }
  | { error: ApiError; page?: never }
)

export function LinkExistingAccountDialog({
  member,
  onClose,
  onDone,
}: {
  member: MemberListItem
  onClose(): void
  onDone(): void
}) {
  const [search, setSearch] = useState(member.email)
  const [appliedSearch, setAppliedSearch] = useState(member.email)
  const [page, setPage] = useState(1)
  const [reloadToken, setReloadToken] = useState(0)
  const [result, setResult] = useState<LoadResult | null>(null)
  const [selectedUserId, setSelectedUserId] = useState('')
  const [searchError, setSearchError] = useState<string | null>(null)
  const [linkError, setLinkError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const idempotency = useIdempotencyKey()
  const requestKey = `${member.memberId}:${appliedSearch}:${page}:${reloadToken}`

  useEffect(() => {
    const controller = new AbortController()
    listLinkableUsers(member.memberId, { page, limit: PAGE_SIZE, search: appliedSearch }, controller.signal)
      .then((response) => setResult({ requestKey, page: response }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setResult({
          requestKey,
          error: error instanceof ApiError ? error : new ApiError({ status: 0, code: 'UNEXPECTED_ERROR' }),
        })
      })
    return () => controller.abort()
  }, [member.memberId, appliedSearch, page, requestKey])

  const loading = result?.requestKey !== requestKey
  const loadError = !loading ? result?.error : undefined
  const candidatePage = !loading ? result?.page : undefined

  const searchCandidates = (event: FormEvent) => {
    event.preventDefault()
    const normalized = search.trim()
    if (normalized.length < 2) {
      setSearchError('Digite pelo menos 2 caracteres do e-mail da conta.')
      return
    }
    setSearchError(null)
    setSelectedUserId('')
    setLinkError(null)
    setPage(1)
    setAppliedSearch(normalized)
  }

  const selectCandidate = (userId: string) => {
    setSelectedUserId(userId)
    setLinkError(null)
  }

  const linkSelectedAccount = async () => {
    if (!selectedUserId) return
    setSubmitting(true)
    setLinkError(null)
    try {
      await linkUserToMember(
        member.memberId,
        selectedUserId,
        idempotency.keyFor({ memberId: member.memberId, userId: selectedUserId }),
      )
      onDone()
    } catch (error) {
      setLinkError(errorMessage(error))
    } finally {
      setSubmitting(false)
    }
  }

  const renderCandidate = (user: LinkableUser) => (
    <label
      key={user.userId}
      className={`flex cursor-pointer gap-3 rounded-control border p-3 ${
        selectedUserId === user.userId ? 'border-action bg-surface-muted' : 'border-border'
      }`}
    >
      <input
        type="radio"
        name="linkable-user"
        value={user.userId}
        checked={selectedUserId === user.userId}
        onChange={() => selectCandidate(user.userId)}
        className="mt-1 accent-action"
      />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="break-all font-medium">{user.email}</span>
        <span className="text-caption text-text-muted">{AFFILIATION_LABELS[user.role]}</span>
        <span className="flex flex-wrap gap-2">
          <StatusBadge label="Conta ativa" tone="success" />
          {user.email.toLowerCase() === member.email.toLowerCase() && (
            <StatusBadge label="E-mail igual ao cadastro" tone="outline" />
          )}
        </span>
      </span>
    </label>
  )

  return (
    <Dialog
      open
      busy={submitting}
      onClose={onClose}
      title="Vincular conta existente"
      description="Associe uma conta de acesso ao cadastro desta pessoa."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button
            icon={<Link2 size={16} aria-hidden="true" />}
            loading={submitting}
            disabled={!selectedUserId || loading || Boolean(loadError)}
            onClick={linkSelectedAccount}
          >
            Vincular conta
          </Button>
        </>
      }
    >
      <InfoBox>
        Vincular associa esta conta ao cadastro e permite que a pessoa entre com ela. Não cria uma conta nem altera
        e-mail ou dados cadastrais. O vínculo não pode ser desfeito por esta tela.
      </InfoBox>

      <div className="grid gap-3 sm:grid-cols-2">
        <section className="flex flex-col gap-2 rounded-card border border-border p-3" aria-label="Cadastro da pessoa">
          <h3 className="text-label font-semibold">Pessoa</h3>
          <p className="break-words font-medium">{member.fullName}</p>
          <p className="break-all text-caption text-text-muted">{member.email}</p>
          <p className="text-caption">{AFFILIATION_LABELS[member.memberAffiliationType]}</p>
          <StatusBadge {...MEMBER_STATUS[member.status]} />
        </section>

        <section className="flex flex-col gap-2 rounded-card border border-border p-3" aria-label="Conta de acesso">
          <h3 className="text-label font-semibold">Conta de acesso</h3>
          <p className="text-caption text-text-muted">
            Selecione uma conta ativa, sem outro vínculo e com perfil compatível.
          </p>
          {!selectedUserId && <p className="text-caption text-text-muted">Nenhuma conta selecionada.</p>}
          {selectedUserId && candidatePage?.data.find((user) => user.userId === selectedUserId) && (
            <p className="break-all font-medium">
              {candidatePage.data.find((user) => user.userId === selectedUserId)?.email}
            </p>
          )}
        </section>
      </div>

      <form onSubmit={searchCandidates} className="flex items-end gap-3">
        <TextField
          className="min-w-0 flex-1"
          label="Buscar conta pelo e-mail"
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          error={searchError ?? undefined}
        />
        <Button type="submit" variant="secondary" disabled={loading}>
          Buscar
        </Button>
      </form>

      {loadError ? (
        <ErrorState
          message={loadError.message}
          correlationId={loadError.retryable ? loadError.correlationId : null}
          onRetry={() => setReloadToken((token) => token + 1)}
        />
      ) : loading ? (
        <p role="status" className="text-body text-text-muted">Buscando contas elegíveis…</p>
      ) : candidatePage && candidatePage.data.length > 0 ? (
        <>
          <div className="flex max-h-56 flex-col gap-2 overflow-y-auto" aria-label="Contas elegíveis">
            {candidatePage.data.map(renderCandidate)}
          </div>
          {candidatePage.meta.total > PAGE_SIZE && (
            <Pagination meta={candidatePage.meta} onPageChange={(nextPage) => {
              setPage(nextPage)
              setSelectedUserId('')
              setLinkError(null)
            }} />
          )}
        </>
      ) : (
        <EmptyState title="Nenhuma conta elegível encontrada">
          Tente outro trecho do e-mail. Só aparecem contas ativas, sem vínculo e com o mesmo perfil da pessoa.
        </EmptyState>
      )}

      {linkError && (
        <InfoBox tone="danger" role="alert">
          {linkError}
        </InfoBox>
      )}
    </Dialog>
  )
}
