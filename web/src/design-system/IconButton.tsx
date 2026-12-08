import type { ButtonHTMLAttributes, ReactNode } from 'react'

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string
  tone?: 'default' | 'danger'
  children: ReactNode
}

/** Ação de linha só com ícone; sempre com `aria-label` em português (spec 05 §10.2 e §10.3). */
export function IconButton({ label, tone = 'default', children, className = '', type = 'button', ...rest }: IconButtonProps) {
  const color = tone === 'danger' ? 'text-danger' : 'text-icon'
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={`inline-flex size-9 items-center justify-center rounded-control ${color} hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
      {...rest}
    >
      {children}
    </button>
  )
}
