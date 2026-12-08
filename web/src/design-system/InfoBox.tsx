import type { ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react'

type Tone = 'info' | 'success' | 'warning' | 'danger'

const TONES: Record<Tone, { box: string; Icon: typeof Info }> = {
  info: { box: 'bg-info-bg text-info', Icon: Info },
  success: { box: 'bg-success-bg text-success', Icon: CheckCircle2 },
  warning: { box: 'bg-warning-bg text-warning', Icon: AlertTriangle },
  danger: { box: 'bg-danger-bg text-danger', Icon: XCircle },
}

/** Caixa "Informativo" (spec 05 §5.4) e avisos em linha. */
export function InfoBox({ title, children, tone = 'info', role }: { title?: string; children?: ReactNode; tone?: Tone; role?: 'alert' | 'status' }) {
  const { box, Icon } = TONES[tone]
  return (
    <div role={role} className={`flex gap-3 rounded-card p-4 ${box}`}>
      <Icon size={20} aria-hidden="true" className="mt-0.5 shrink-0" />
      <div className="flex flex-col gap-1 text-body">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div>{children}</div>}
      </div>
    </div>
  )
}
