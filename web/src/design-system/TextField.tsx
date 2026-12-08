import { useId, useState, type InputHTMLAttributes } from 'react'
import { Eye, EyeOff, Lock } from 'lucide-react'

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  label: string
  error?: string
  hint?: string
  /** Campo de senha com botão de mostrar/ocultar. */
  revealable?: boolean
}

/**
 * Campo de texto (spec 05 §10.2): rótulo ligado ao input, borda `--color-border`, mensagem de erro
 * e, quando só leitura, fundo `--color-surface-muted` com ícone `Lock`.
 */
export function TextField({ label, error, hint, revealable = false, readOnly, type = 'text', className = '', ...rest }: TextFieldProps) {
  const id = useId()
  const [revealed, setRevealed] = useState(false)
  const describedBy = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ') || undefined
  const inputType = revealable ? (revealed ? 'text' : 'password') : type

  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-label font-medium text-text-muted">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={inputType}
          readOnly={readOnly}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`h-10 w-full rounded-control border bg-background px-3 text-body text-text placeholder:text-text-muted/70 ${
            error ? 'border-danger' : 'border-border'
          } ${readOnly ? 'bg-surface-muted pr-9 text-text-muted' : ''} ${revealable ? 'pr-10' : ''}`}
          {...rest}
        />
        {readOnly && <Lock size={16} aria-hidden="true" className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-text-muted" />}
        {revealable && !readOnly && (
          <button
            type="button"
            onClick={() => setRevealed((v) => !v)}
            aria-label={revealed ? 'Ocultar senha' : 'Mostrar senha'}
            aria-pressed={revealed}
            className="absolute top-1/2 right-1 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-control text-text-muted hover:bg-surface-muted"
          >
            {revealed ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
          </button>
        )}
      </div>
      {hint && !error && (
        <p id={`${id}-hint`} className="text-caption text-text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-caption text-danger">
          {error}
        </p>
      )}
    </div>
  )
}
