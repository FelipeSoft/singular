import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ChevronRight } from 'lucide-react'

/**
 * Título da página com *breadcrumb* e indicadores à direita (spec 05 §5.1 e §5.4).
 * Em páginas internas, `titleTo` transforma o título em link para a página mãe e
 * mostra o botão de voltar.
 */
export function PageHeader({
  title,
  titleTo,
  trail = [],
  actions,
}: {
  title: string
  titleTo?: string
  trail?: string[]
  actions?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-3">
        {titleTo && (
          <Link
            to={titleTo}
            aria-label={`Voltar para ${title}`}
            title={`Voltar para ${title}`}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-control border border-border text-text-muted transition-colors hover:bg-surface-muted hover:text-text focus-visible:outline-2 focus-visible:outline-primary"
          >
            <ArrowLeft size={18} aria-hidden="true" />
          </Link>
        )}
        <nav aria-label="Você está em">
          <ol className="flex flex-wrap items-center gap-1.5">
            <li>
              {titleTo ? (
                <Link to={titleTo} className="text-page-title font-bold hover:underline">
                  {title}
                </Link>
              ) : (
                <h1 className="text-page-title font-bold">{title}</h1>
              )}
            </li>
            {trail.map((item, index) => (
              <li key={item} className="flex items-center gap-1.5 text-page-title text-text-muted">
                <ChevronRight size={18} aria-hidden="true" />
                {titleTo && index === trail.length - 1 ? (
                  <h1 aria-current="page">{item}</h1>
                ) : (
                  <span>{item}</span>
                )}
              </li>
            ))}
          </ol>
        </nav>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
    </div>
  )
}
