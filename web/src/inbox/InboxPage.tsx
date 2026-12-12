import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Check, ChevronRight, Inbox, X } from 'lucide-react'
import { ApiError } from '../api/client'
import type { PaginationMeta } from '../api/pagination'
import { useIdempotencyKey } from '../api/useIdempotencyKey'
import { Button } from '../design-system/Button'
import { Dialog } from '../design-system/Dialog'
import { FilterBar } from '../design-system/FilterBar'
import { IconButton } from '../design-system/IconButton'
import { InfoBox } from '../design-system/InfoBox'
import { PageHeader } from '../design-system/PageHeader'
import { Pagination } from '../design-system/Pagination'
import { Select } from '../design-system/Select'
import { EmptyState, ErrorState } from '../design-system/States'
import { Table, type Column } from '../design-system/Table'
import { Textarea } from '../design-system/Textarea'
import { useToast } from '../design-system/toast-context'
import { StudentLookup, type StudentOption } from '../pages/enrollments/StudentLookup'
import { createCatalogLookups } from './catalog-lookups'
import { PAGE_SIZE, REQUEST_TYPES, type InboxFilters, type RequestType } from './request-types'

type Row = object
type Decision = { row: Row; kind: 'approve' | 'reject' }

const ALL_TAB = 'todas'
const RESPONSE_MAX = 500

function toApiError(error: unknown): ApiError {
  return error instanceof ApiError ? error : new ApiError({ status: 0, code: 'UNEXPECTED_ERROR' })
}

/** Caixa de Entrada (`/solicitacoes`, spec 05 §5.5.8): pedidos que esperam a secretaria ou a coordenação. */
export function InboxPage() {
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const lookups = useMemo(() => createCatalogLookups(), [])
  const activeKey = params.get('tipo') ?? ALL_TAB
  const activeType = REQUEST_TYPES.find((type) => type.key === activeKey) ?? null

  const [counts, setCounts] = useState<Record<string, number | null>>({})
  const [countsToken, setCountsToken] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    for (const type of REQUEST_TYPES) {
      type
        .countPending(controller.signal)
        .then((total) => setCounts((current) => ({ ...current, [type.key]: total })))
        .catch(() => {
          if (!controller.signal.aborted) setCounts((current) => ({ ...current, [type.key]: null }))
        })
    }
    return () => controller.abort()
  }, [countsToken])

  const selectTab = (key: string) => {
    setParams(key === ALL_TAB ? {} : { tipo: key })
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Caixa de Entrada" />

      <div role="tablist" aria-label="Tipos de solicitação" className="flex flex-wrap gap-2 border-b border-border">
        <Button
          role="tab"
          aria-selected={!activeType}
          variant={!activeType ? 'secondary' : 'ghost'}
          onClick={() => selectTab(ALL_TAB)}
          icon={<Inbox size={16} aria-hidden="true" />}
        >
          Todas
        </Button>
        {REQUEST_TYPES.map((type) => {
          const Icon = type.icon
          const count = counts[type.key]
          return (
            <Button
              key={type.key}
              role="tab"
              aria-selected={activeType?.key === type.key}
              variant={activeType?.key === type.key ? 'secondary' : 'ghost'}
              onClick={() => selectTab(type.key)}
              icon={<Icon size={16} aria-hidden="true" />}
            >
              {type.label}
              {typeof count === 'number' && count > 0 && (
                <span className="ml-1 rounded-full bg-text px-2 text-caption font-semibold text-background">{count}</span>
              )}
            </Button>
          )
        })}
      </div>

      {activeType ? (
        <RequestTypePanel
          key={activeType.key}
          type={activeType}
          lookups={lookups}
          onDecided={() => setCountsToken((token) => token + 1)}
          toast={toast}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {REQUEST_TYPES.map((type) => {
            const Icon = type.icon
            const count = counts[type.key]
            return (
              <button
                key={type.key}
                type="button"
                onClick={() => selectTab(type.key)}
                className="flex items-center gap-4 rounded-card border border-border p-5 text-left transition-colors hover:bg-surface-muted"
              >
                <Icon size={28} aria-hidden="true" className="text-icon" />
                <span className="flex flex-1 flex-col">
                  <span className="text-section-title font-semibold">{type.label}</span>
                  <span className="text-caption text-text-muted">{type.description}</span>
                </span>
                <span className="flex flex-col items-end">
                  <span className="text-page-title font-bold">{count === undefined ? '…' : count === null ? '—' : count}</span>
                  <span className="text-caption text-text-muted">pendentes</span>
                </span>
                <ChevronRight size={18} aria-hidden="true" className="text-text-muted" />
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

function RequestTypePanel({
  type,
  lookups,
  onDecided,
  toast,
}: {
  type: RequestType<Row>
  lookups: ReturnType<typeof createCatalogLookups>
  onDecided(): void
  toast: ReturnType<typeof useToast>
}) {
  const defaultStatus = type.statusOptions[0]!.value
  const { keyFor, reset: resetKey } = useIdempotencyKey()

  const [draftStatus, setDraftStatus] = useState(defaultStatus)
  const [draftStudent, setDraftStudent] = useState<StudentOption | null>(null)
  const [filters, setFilters] = useState<InboxFilters>({ status: defaultStatus })
  const [page, setPage] = useState(1)
  const [rows, setRows] = useState<Row[]>([])
  const [meta, setMeta] = useState<PaginationMeta>({ page: 1, limit: PAGE_SIZE, total: 0 })
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<ApiError | null>(null)
  const [reloadToken, setReloadToken] = useState(0)

  const [decision, setDecision] = useState<Decision | null>(null)
  const [response, setResponse] = useState('')
  const [responseError, setResponseError] = useState<string | null>(null)
  const [decisionError, setDecisionError] = useState<ApiError | null>(null)
  const [deciding, setDeciding] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    type
      .list(filters, page, lookups, controller.signal)
      .then((result) => {
        setRows(result.data)
        setMeta(result.meta)
        setLoadError(null)
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setLoadError(toApiError(error))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [type, filters, page, lookups, reloadToken])

  const reload = useCallback(() => {
    setLoading(true)
    setReloadToken((token) => token + 1)
  }, [])

  const applyFilters = () => {
    setLoading(true)
    setPage(1)
    setFilters({ status: draftStatus, ...(draftStudent ? { studentId: draftStudent.memberId } : {}) })
  }

  const clearFilters = () => {
    setDraftStatus(defaultStatus)
    setDraftStudent(null)
    setLoading(true)
    setPage(1)
    setFilters({ status: defaultStatus })
  }

  const openDecision = (row: Row, kind: Decision['kind']) => {
    resetKey()
    setDecision({ row, kind })
    setResponse('')
    setResponseError(null)
    setDecisionError(null)
  }

  const closeDecision = () => {
    if (deciding) return
    setDecision(null)
  }

  const confirmDecision = async () => {
    if (!decision) return
    const text = response.trim()
    if (decision.kind === 'reject' && text.length < 3) {
      setResponseError('Escreva o parecer com pelo menos 3 caracteres.')
      return
    }
    if (text.length > RESPONSE_MAX) {
      setResponseError(`O parecer pode ter até ${RESPONSE_MAX} caracteres.`)
      return
    }
    setResponseError(null)
    setDecisionError(null)
    setDeciding(true)
    const idempotencyKey = keyFor({ id: type.rowKey(decision.row), kind: decision.kind, text })
    try {
      if (decision.kind === 'approve') await type.approve(decision.row, text || null, idempotencyKey)
      else await type.reject(decision.row, text, idempotencyKey)
      toast.show(decision.kind === 'approve' ? 'Pedido aprovado.' : 'Pedido reprovado.', 'success')
      resetKey()
      setDecision(null)
      onDecided()
      reload()
    } catch (error) {
      const apiError = toApiError(error)
      if (type.notPendingCodes.includes(apiError.code)) {
        toast.show('Este pedido não está mais pendente.', 'danger')
        setDecision(null)
        onDecided()
        reload()
      } else {
        setDecisionError(apiError)
      }
    } finally {
      setDeciding(false)
    }
  }

  const columns: Column<Row>[] = [
    ...type.columns(lookups),
    {
      key: 'actions',
      header: 'Ações',
      className: 'w-28 text-right',
      render: (row) =>
        type.isPending(row) ? (
          <div className="inline-flex items-center justify-end gap-1">
            <IconButton label="Aprovar pedido" onClick={() => openDecision(row, 'approve')}>
              <Check size={18} aria-hidden="true" />
            </IconButton>
            <IconButton tone="danger" label="Reprovar pedido" onClick={() => openDecision(row, 'reject')}>
              <X size={18} aria-hidden="true" />
            </IconButton>
          </div>
        ) : null,
    },
  ]

  const statusLabel = type.statusOptions.find((option) => option.value === filters.status)?.label.toLowerCase() ?? ''

  return (
    <div className="flex flex-col gap-4">
      <FilterBar onSubmit={applyFilters} onClear={clearFilters}>
        <div className="w-48">
          <Select
            label="Estado"
            value={draftStatus}
            onChange={(event) => setDraftStatus(event.target.value)}
            options={type.statusOptions}
          />
        </div>
        <div className="w-80">
          <StudentLookup value={draftStudent} onChange={setDraftStudent} />
        </div>
      </FilterBar>

      {loadError ? (
        <ErrorState message={loadError.message} correlationId={loadError.retryable ? loadError.correlationId : null} onRetry={reload} />
      ) : (
        <>
          <Table
            caption={`${type.label}: ${statusLabel}`}
            columns={columns}
            rows={rows}
            rowKey={type.rowKey}
            loading={loading}
            empty={
              <EmptyState title={filters.status === 'PENDING' ? 'Nenhum pedido pendente' : 'Nenhum pedido encontrado'}>
                {filters.status === 'PENDING' ? 'Tudo em dia por aqui.' : 'Não há pedidos para os filtros selecionados.'}
              </EmptyState>
            }
          />
          <Pagination
            meta={meta}
            onPageChange={(next) => {
              setLoading(true)
              setPage(next)
            }}
          />
        </>
      )}

      <Dialog
        open={Boolean(decision)}
        onClose={closeDecision}
        busy={deciding}
        title={decision?.kind === 'approve' ? 'Aprovar pedido' : 'Reprovar pedido'}
        description={decision ? type.summary(decision.row, lookups) : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={closeDecision} disabled={deciding}>
              Cancelar
            </Button>
            <Button
              variant={decision?.kind === 'reject' ? 'danger' : 'primary'}
              loading={deciding}
              onClick={() => void confirmDecision()}
            >
              {decision?.kind === 'approve' ? 'Confirmar aprovação' : 'Confirmar reprovação'}
            </Button>
          </>
        }
      >
        {decision?.kind === 'approve' && type.approveWarning && <InfoBox title="Atenção">{type.approveWarning}</InfoBox>}
        {decisionError && (
          <InfoBox tone="danger" role="alert" title="Não foi possível registrar a decisão">
            {decisionError.message}
          </InfoBox>
        )}
        <Textarea
          label={decision?.kind === 'reject' ? 'Parecer' : 'Parecer (opcional)'}
          placeholder={decision?.kind === 'reject' ? 'Explique ao aluno o motivo da reprovação…' : 'Observação opcional sobre a aprovação…'}
          value={response}
          maxLength={RESPONSE_MAX}
          disabled={deciding}
          error={responseError ?? undefined}
          onChange={(event) => {
            resetKey()
            setResponse(event.target.value)
          }}
        />
      </Dialog>
    </div>
  )
}
