import { CircleUser, Menu } from 'lucide-react'
import type { CurrentSession } from '../api/auth'
import { ROLE_LABELS } from '../session/roles'

export function Logo() {
  return (
    <span className="text-section-title font-bold tracking-[0.2em] text-primary" aria-label="Singular">
      SINGULAR
    </span>
  )
}

/** Cabeçalho (spec 05 §5.1): logo, nome (ou e-mail sem membro vinculado), perfil e avatar. */
export function Header({ user, drawerOpen, onToggleDrawer }: { user: CurrentSession['user']; drawerOpen: boolean; onToggleDrawer(): void }) {
  return (
    <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-border bg-background px-5">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onToggleDrawer}
          aria-expanded={drawerOpen}
          aria-controls="app-drawer"
          aria-label="Menu"
          className="inline-flex size-9 items-center justify-center rounded-control text-icon hover:bg-surface-muted lg:hidden"
        >
          <Menu size={20} aria-hidden="true" />
        </button>
        <Logo />
      </div>
      <div className="flex items-center gap-3">
        <div className="flex flex-col items-end leading-tight">
          <span className="max-w-[16rem] truncate text-body font-semibold">{user.fullName ?? user.email}</span>
          <span className="text-caption text-text-muted">{ROLE_LABELS[user.role]}</span>
        </div>
        <CircleUser size={32} aria-hidden="true" className="text-text-muted" strokeWidth={1.5} />
      </div>
    </header>
  )
}
