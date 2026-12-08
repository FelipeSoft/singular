import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Spinner } from './Spinner'

type Variant = 'primary' | 'secondary' | 'danger' | 'danger-icon' | 'ghost'

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-action text-on-action hover:bg-action/85',
  secondary: 'bg-surface-muted text-text border border-border hover:bg-border/60',
  danger: 'bg-danger text-on-danger hover:bg-danger/90',
  'danger-icon': 'bg-danger text-on-danger hover:bg-danger/90 px-2.5',
  ghost: 'bg-transparent text-text hover:bg-surface-muted',
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  loading?: boolean
  icon?: ReactNode
}

/** Botão base (spec 05 §10.2). Carregando bloqueia o clique duplo. */
export function Button({ variant = 'primary', loading = false, icon, children, className = '', disabled, type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex h-10 items-center justify-center gap-2 rounded-control px-4 text-body font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${VARIANTS[variant]} ${className}`}
      {...rest}
    >
      {loading ? <Spinner size={16} /> : icon}
      {children}
    </button>
  )
}
