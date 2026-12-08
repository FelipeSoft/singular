import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { PaginationMeta } from '../api/pagination'

/** Páginas visíveis: primeira, última e a atual com as vizinhas, com reticências nos saltos. */
function pageList(current: number, total: number): (number | 'gap')[] {
  const pages = new Set([1, total, current - 1, current, current + 1].filter((p) => p >= 1 && p <= total))
  const sorted = [...pages].sort((a, b) => a - b)
  const out: (number | 'gap')[] = []
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push('gap')
    out.push(p)
  })
  return out
}

/** Rodapé das listagens (spec 05 §5.4 e §6.3). */
export function Pagination({ meta, onPageChange }: { meta: PaginationMeta; onPageChange(page: number): void }) {
  const totalPages = Math.max(1, Math.ceil(meta.total / meta.limit))
  const base = 'inline-flex h-9 min-w-9 items-center justify-center rounded-control border px-2 text-body'
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <p className="text-body text-text-muted">
        Total de Registros: <span className="font-semibold text-text">{meta.total}</span>
      </p>
      <nav aria-label="Paginação" className="flex flex-col items-end gap-1.5">
        <ul className="flex items-center gap-1.5">
          <li>
            <button type="button" className={`${base} border-border disabled:opacity-40`} disabled={meta.page <= 1} onClick={() => onPageChange(meta.page - 1)} aria-label="Página anterior">
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
          </li>
          {pageList(Math.min(meta.page, totalPages), totalPages).map((p, i) =>
            p === 'gap' ? (
              <li key={`gap-${i}`} aria-hidden="true" className="px-1 text-text-muted">
                …
              </li>
            ) : (
              <li key={p}>
                <button
                  type="button"
                  aria-current={p === meta.page ? 'page' : undefined}
                  aria-label={`Página ${p}`}
                  onClick={() => onPageChange(p)}
                  className={`${base} ${p === meta.page ? 'border-primary bg-primary font-semibold text-on-primary' : 'border-border bg-background'}`}
                >
                  {p}
                </button>
              </li>
            ),
          )}
          <li>
            <button type="button" className={`${base} border-border disabled:opacity-40`} disabled={meta.page >= totalPages} onClick={() => onPageChange(meta.page + 1)} aria-label="Próxima página">
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </li>
        </ul>
        <p className="text-caption text-text-muted">
          {Math.min(meta.page, totalPages)} de {totalPages} páginas
        </p>
      </nav>
    </div>
  )
}
