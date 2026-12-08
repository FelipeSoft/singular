import type { FormEvent, ReactNode } from 'react'
import { Filter, FilterX } from 'lucide-react'
import { Button } from './Button'

/** Bloco "Filtros" (spec 05 §5.4): campos, limpar (vermelho, só ícone) e "Filtrar" (preto). */
export function FilterBar({ children, onSubmit, onClear }: { children: ReactNode; onSubmit(): void; onClear(): void }) {
  const submit = (event: FormEvent) => {
    event.preventDefault()
    onSubmit()
  }
  return (
    <form onSubmit={submit} role="search" aria-label="Filtros" className="flex flex-col gap-4 rounded-card border border-border p-5">
      <div className="flex items-center gap-2 text-section-title font-semibold">
        <Filter size={18} aria-hidden="true" className="text-icon" />
        Filtros
      </div>
      <div className="flex flex-wrap items-end gap-4">
        {children}
        <div className="flex gap-2">
          <Button variant="danger-icon" onClick={onClear} aria-label="Limpar filtros" title="Limpar filtros" icon={<FilterX size={18} aria-hidden="true" />} />
          <Button type="submit">Filtrar</Button>
        </div>
      </div>
    </form>
  )
}
