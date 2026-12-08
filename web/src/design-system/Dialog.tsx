import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { IconButton } from './IconButton'

export interface DialogProps {
  open: boolean
  title: string
  description?: ReactNode
  onClose(): void
  children?: ReactNode
  footer?: ReactNode
  /** Impede fechar enquanto um envio está em andamento. */
  busy?: boolean
}

/**
 * Diálogo modal (spec 05 §10.2): `<dialog>` nativo com `showModal()`, que deixa o resto da página
 * inerte e prende o foco; fecha com `Esc` e devolve o foco a quem o abriu (§10.3).
 */
export function Dialog({ open, title, description, onClose, children, footer, busy = false }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const opener = useRef<Element | null>(null)
  const titleId = useId()
  const descriptionId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) {
      opener.current = document.activeElement
      dialog.showModal()
    } else if (!open && dialog.open) {
      dialog.close()
      if (opener.current instanceof HTMLElement) opener.current.focus()
    }
  }, [open])

  // Diálogo desmontado aberto (a página o tira da árvore ao concluir): devolve o foco mesmo assim.
  useEffect(
    () => () => {
      if (opener.current instanceof HTMLElement) opener.current.focus()
    },
    [],
  )

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose()
      }}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-card border border-border bg-background p-0 text-text shadow-subtle backdrop:bg-black/40"
    >
      {open && (
        <div className="flex flex-col gap-5 p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <h2 id={titleId} className="text-section-title font-semibold">
                {title}
              </h2>
              {description && (
                <div id={descriptionId} className="text-body text-text-muted">
                  {description}
                </div>
              )}
            </div>
            <IconButton label="Fechar" onClick={onClose} disabled={busy} className="-mt-1 -mr-2 text-text-muted">
              <X size={18} aria-hidden="true" />
            </IconButton>
          </div>
          {children}
          {footer && <div className="flex flex-wrap justify-end gap-3">{footer}</div>}
        </div>
      )}
    </dialog>
  )
}
