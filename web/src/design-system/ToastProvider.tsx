import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { CheckCircle2, Info, X, XCircle } from 'lucide-react'
import { ToastContext, type ToastTone } from './toast-context'

interface ToastItem {
  id: number
  message: string
  tone: ToastTone
}

const TONES: Record<ToastTone, { cls: string; Icon: typeof Info }> = {
  success: { cls: 'border-success/30 bg-success-bg text-success', Icon: CheckCircle2 },
  danger: { cls: 'border-danger/30 bg-danger-bg text-danger', Icon: XCircle },
  info: { cls: 'border-info/30 bg-info-bg text-info', Icon: Info },
}

let nextId = 1

/** Avisos não bloqueantes (spec 05 §10.2), anunciados por leitor de tela. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])

  const dismiss = useCallback((id: number) => setItems((list) => list.filter((t) => t.id !== id)), [])
  const show = useCallback(
    (message: string, tone: ToastTone = 'success') => {
      const id = nextId++
      setItems((list) => [...list, { id, message, tone }])
      window.setTimeout(() => dismiss(id), 5000)
    },
    [dismiss],
  )
  const api = useMemo(() => ({ show }), [show])

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed right-5 bottom-5 z-50 flex w-[min(24rem,calc(100vw-2.5rem))] flex-col gap-2">
        {items.map((t) => {
          const { cls, Icon } = TONES[t.tone]
          return (
            <div key={t.id} role="status" className={`pointer-events-auto flex items-start gap-3 rounded-card border p-3 shadow-subtle ${cls}`}>
              <Icon size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
              <p className="flex-1 text-body">{t.message}</p>
              <button type="button" aria-label="Fechar aviso" onClick={() => dismiss(t.id)} className="rounded-control p-0.5 hover:bg-black/5">
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}
