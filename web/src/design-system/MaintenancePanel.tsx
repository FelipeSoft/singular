import type { FormEvent, ReactNode } from 'react'
import { SquarePen } from 'lucide-react'
import { Button } from './Button'

/**
 * Bloco "Manutenção" (spec 05 §5.4): cabeçalho com ícone, "Modo Ativo: Criação/Edição",
 * campos e botões "Cancelar" (secundário) e "Salvar" (primário preto).
 */
export function MaintenancePanel({
  mode,
  title = 'Manutenção',
  children,
  onSubmit,
  onCancel,
  submitting = false,
  submitLabel = 'Salvar',
  error,
}: {
  mode: 'create' | 'edit'
  title?: string
  children: ReactNode
  onSubmit(): void
  onCancel(): void
  submitting?: boolean
  submitLabel?: string
  error?: ReactNode
}) {
  const submit = (event: FormEvent) => {
    event.preventDefault()
    onSubmit()
  }
  return (
    <form onSubmit={submit} noValidate aria-label={title} className="flex flex-col gap-5 rounded-card border border-border p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-section-title font-semibold">
          <SquarePen size={18} aria-hidden="true" className="text-icon" />
          {title}
        </div>
        <span className="text-caption font-medium text-text-muted">
          Modo Ativo: {mode === 'edit' ? 'Edição' : 'Criação'}
        </span>
      </div>
      {error}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{children}</div>
      <div className="flex flex-wrap justify-end gap-3">
        <Button variant="secondary" onClick={onCancel} disabled={submitting}>
          Cancelar
        </Button>
        <Button type="submit" loading={submitting}>
          {submitLabel}
        </Button>
      </div>
    </form>
  )
}
