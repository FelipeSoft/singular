import type { ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'

/** Título da página com *breadcrumb* e indicadores à direita (spec 05 §5.1 e §5.4). */
export function PageHeader({ title, trail = [], actions }: { title: string; trail?: string[]; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <nav aria-label="Você está em">
        <ol className="flex flex-wrap items-center gap-1.5">
          <li>
            <h1 className="text-page-title font-bold">{title}</h1>
          </li>
          {trail.map((item) => (
            <li key={item} className="flex items-center gap-1.5 text-page-title text-text-muted">
              <ChevronRight size={18} aria-hidden="true" />
              <span>{item}</span>
            </li>
          ))}
        </ol>
      </nav>
      {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
    </div>
  )
}
