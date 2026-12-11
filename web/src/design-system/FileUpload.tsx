import { useId, useRef, type ChangeEvent } from 'react'
import { Paperclip, Trash2 } from 'lucide-react'
import { Button } from './Button'

export interface FileUploadProps {
  label: string
  accept?: string
  hint?: string
  error?: string
  file: File | null
  disabled?: boolean
  onFileChange(file: File | null): void
}

export function FileUpload({ label, accept, hint, error, file, disabled = false, onFileChange }: FileUploadProps) {
  const id = useId()
  const inputRef = useRef<HTMLInputElement>(null)

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0] ?? null
    onFileChange(selected)
  }

  const handleClear = () => {
    if (inputRef.current) inputRef.current.value = ''
    onFileChange(null)
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-label font-medium text-text-muted">
        {label}
      </label>
      <div
        className={`flex flex-wrap items-center justify-between gap-3 rounded-control border bg-background px-3 py-2.5 ${
          error ? 'border-danger' : 'border-border'
        }`}
      >
        <input
          ref={inputRef}
          id={id}
          type="file"
          accept={accept}
          disabled={disabled}
          onChange={handleChange}
          className="sr-only"
        />
        <div className="flex min-w-0 items-center gap-2 text-body">
          <Paperclip size={16} aria-hidden="true" className="shrink-0 text-text-muted" />
          <span className={file ? 'truncate font-medium text-text' : 'truncate text-text-muted'}>
            {file ? `${file.name} (${(file.size / 1024).toFixed(0)} KB)` : 'Nenhum arquivo selecionado'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {file && (
            <Button
              type="button"
              variant="ghost"
              disabled={disabled}
              onClick={handleClear}
              aria-label="Remover arquivo"
              icon={<Trash2 size={16} aria-hidden="true" />}
            >
              Remover
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            {file ? 'Trocar arquivo' : 'Selecionar arquivo'}
          </Button>
        </div>
      </div>
      {hint && !error && <p className="text-caption text-text-muted">{hint}</p>}
      {error && <p className="text-caption text-danger">{error}</p>}
    </div>
  )
}