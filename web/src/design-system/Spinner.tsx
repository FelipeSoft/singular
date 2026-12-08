import { LoaderCircle } from 'lucide-react'

export function Spinner({ size = 20, label }: { size?: number; label?: string }) {
  return (
    <span role={label ? 'status' : undefined} className="inline-flex items-center gap-2 text-text-muted">
      <LoaderCircle size={size} className="animate-spin" aria-hidden="true" />
      {label && <span>{label}</span>}
    </span>
  )
}

/** Carregamento de tela cheia (abertura da sessão, spec 05 §4). */
export function FullScreenSpinner({ label = 'Carregando…' }: { label?: string }) {
  return (
    <div className="flex min-h-svh items-center justify-center">
      <Spinner size={28} label={label} />
    </div>
  )
}
