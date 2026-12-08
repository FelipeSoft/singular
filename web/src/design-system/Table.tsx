import type { ReactNode } from 'react'
import { Spinner } from './Spinner'

export interface Column<T> {
  key: string
  header: string
  render(row: T): ReactNode
  className?: string
}

/** Tabela base (spec 05 §10.2): rola na horizontal dentro do bloco em telas estreitas (§5.1). */
export function Table<T>({ columns, rows, rowKey, loading, empty, caption }: {
  columns: Column<T>[]
  rows: T[]
  rowKey(row: T): string
  loading?: boolean
  empty?: ReactNode
  caption: string
}) {
  return (
    <div className="overflow-x-auto rounded-card border border-border" aria-busy={loading || undefined}>
      <table className="w-full min-w-[48rem] border-collapse text-left text-body">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-surface-muted">
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" className={`px-4 py-3 text-label font-semibold text-text-muted ${c.className ?? ''}`}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr>
              <td colSpan={columns.length} className="px-4 py-10 text-center">
                <Spinner label="Carregando…" />
              </td>
            </tr>
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length}>{empty}</td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={rowKey(row)} className="border-t border-border align-middle">
                {columns.map((c) => (
                  <td key={c.key} className={`px-4 py-3 ${c.className ?? ''}`}>
                    {c.render(row)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  )
}
