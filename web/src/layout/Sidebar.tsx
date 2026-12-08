import { useId, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { ChevronDown, LogOut, Settings } from 'lucide-react'
import type { Role } from '../api/auth'
import { groupsForRole, topItemsForRole, type MenuGroup, type MenuItem } from './menu'

const itemBase = 'flex items-center gap-3 rounded-control border px-3 py-2 text-body font-medium transition-colors'
const itemClass = ({ isActive }: { isActive: boolean }) =>
  `${itemBase} ${isActive ? 'border-sidebar-active-border bg-sidebar-active-bg text-text-muted' : 'border-transparent text-text hover:bg-sidebar-active-bg/70'}`

function isInside(pathname: string, item: MenuItem): boolean {
  return pathname === item.path || (item.matchPrefix === true && pathname.startsWith(`${item.path}/`))
}

function Group({ group, pathname, onNavigate }: { group: MenuGroup; pathname: string; onNavigate?: () => void }) {
  const containsCurrent = group.items.some((i) => isInside(pathname, i))
  const [open, setOpen] = useState(containsCurrent)
  const listId = useId()
  const Icon = group.icon
  return (
    <li>
      <button
        type="button"
        aria-expanded={open || containsCurrent}
        aria-controls={listId}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-3 rounded-control px-3 py-2 text-body font-semibold text-text hover:bg-sidebar-active-bg/70"
      >
        <Icon size={18} aria-hidden="true" className="text-icon" />
        <span className="flex-1 text-left">{group.label}</span>
        <ChevronDown size={16} aria-hidden="true" className={`transition-transform ${open || containsCurrent ? 'rotate-180' : ''}`} />
      </button>
      <ul id={listId} hidden={!(open || containsCurrent)} className="mt-1 flex flex-col gap-1 pl-7">
        {group.items.map((item) => (
          <li key={item.path}>
            <NavLink to={item.path} end={!item.matchPrefix} className={itemClass} onClick={onNavigate}>
              {item.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </li>
  )
}

/** Menu lateral (spec 05 §5.1): Página Inicial, rótulo "Menu", grupos do perfil e, no rodapé, Configurações e Sair. */
export function Sidebar({ role, onSignOut, signingOut, onNavigate }: { role: Role; onSignOut(): void; signingOut: boolean; onNavigate?: () => void }) {
  const { pathname } = useLocation()
  return (
    <nav aria-label="Menu principal" className="flex h-full flex-col gap-5 overflow-y-auto bg-sidebar-bg px-4 py-5">
      <ul className="flex flex-col gap-1">
        {topItemsForRole(role).map(({ icon: Icon, ...item }) => (
          <li key={item.path}>
            <NavLink to={item.path} end className={itemClass} onClick={onNavigate}>
              <Icon size={18} aria-hidden="true" className="text-icon" />
              {item.label}
            </NavLink>
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-2">
        <p className="px-3 text-caption font-semibold tracking-wide text-text-muted uppercase">Menu</p>
        <ul className="flex flex-col gap-1">
          {groupsForRole(role).map((group) => (
            <Group key={group.label} group={group} pathname={pathname} onNavigate={onNavigate} />
          ))}
        </ul>
      </div>
      <ul className="mt-auto flex flex-col gap-1 border-t border-border pt-4">
        <li>
          <NavLink to="/configuracoes" className={itemClass} onClick={onNavigate}>
            <Settings size={18} aria-hidden="true" className="text-icon" />
            Configurações
          </NavLink>
        </li>
        <li>
          <button
            type="button"
            onClick={onSignOut}
            disabled={signingOut}
            className={`${itemBase} w-full border-transparent text-danger hover:bg-sidebar-active-bg/70 disabled:opacity-60`}
          >
            <LogOut size={18} aria-hidden="true" />
            {signingOut ? 'Saindo…' : 'Sair'}
          </button>
        </li>
      </ul>
    </nav>
  )
}
