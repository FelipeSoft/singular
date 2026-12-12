import type { ReactNode } from 'react'
import { Inbox, RotateCcw, TriangleAlert } from 'lucide-react'
import { Button } from './Button'

/** Erro com `correlationId` e "Tentar de novo" (spec 05 §7). */
export function ErrorState({
  message,
  correlationId,
  onRetry,
  children,
}: {
  message: string
  correlationId?: string | null
  onRetry?: () => void
  children?: ReactNode
}) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 rounded-card border border-border px-6 py-10 text-center">
      <TriangleAlert size={28} aria-hidden="true" className="text-danger" />
      <p className="text-body font-medium">{message}</p>
      {children && <div className="text-body text-text-muted">{children}</div>}
      {correlationId && <p className="text-caption text-text-muted">Código para o suporte: {correlationId}</p>}
      {onRetry && (
        <Button variant="secondary" icon={<RotateCcw size={16} aria-hidden="true" />} onClick={onRetry}>
          Tentar de novo
        </Button>
      )}
    </div>
  )
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
      <Inbox size={28} aria-hidden="true" className="text-text-muted" />
      <p className="text-body font-medium">{title}</p>
      {children && <div className="text-body text-text-muted">{children}</div>}
    </div>
  )
}
