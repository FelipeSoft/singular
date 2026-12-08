/** Selo de estado (spec 05 §11.3): sempre com texto em português, nunca só a cor. */
export type BadgeStyle = 'solid' | 'outline' | 'soft' | 'success' | 'warning' | 'danger'

const STYLES: Record<BadgeStyle, string> = {
  solid: 'bg-action text-on-action',
  outline: 'border border-border text-text',
  soft: 'bg-surface-muted text-text-muted',
  success: 'bg-success-bg text-success',
  warning: 'bg-warning-bg text-warning',
  danger: 'bg-danger-bg text-danger',
}

export function StatusBadge({ label, tone }: { label: string; tone: BadgeStyle }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-caption font-medium whitespace-nowrap ${STYLES[tone]}`}>{label}</span>
}
