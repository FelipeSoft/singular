import { useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { useSession, useCurrentUser } from '../session/session-context'
import { useToast } from '../design-system/toast-context'
import { ApiError } from '../api/client'
import { Header } from './Header'
import { Sidebar } from './Sidebar'

/**
 * Shell (spec 05 §5.1): cabeçalho, menu lateral fixo a partir de `lg` (1024px) e gaveta abaixo disso,
 * que fecha com `Esc`, clique fora ou ao navegar.
 */
export function AppShell() {
  const user = useCurrentUser()
  const { signOut } = useSession()
  const toast = useToast()
  const location = useLocation()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)

  useEffect(() => {
    if (!drawerOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drawerOpen])

  const handleSignOut = async () => {
    setSigningOut(true)
    try {
      await signOut()
    } catch (error) {
      toast.show(error instanceof ApiError ? error.message : 'Não foi possível sair. Tente de novo.', 'danger')
      setSigningOut(false)
    }
  }

  const sidebar = (onNavigate?: () => void) => <Sidebar role={user.role} onSignOut={handleSignOut} signingOut={signingOut} onNavigate={onNavigate} />

  return (
    <div className="flex h-svh flex-col">
      <Header user={user} drawerOpen={drawerOpen} onToggleDrawer={() => setDrawerOpen((v) => !v)} />
      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-72 shrink-0 border-r border-border lg:block">{sidebar()}</aside>
        {drawerOpen && (
          <div className="fixed inset-0 top-16 z-40 lg:hidden">
            <button type="button" aria-label="Fechar menu" tabIndex={-1} className="absolute inset-0 bg-black/40" onClick={() => setDrawerOpen(false)} />
            <aside id="app-drawer" className="relative h-full w-72 max-w-[85vw] border-r border-border shadow-subtle">
              {sidebar(() => setDrawerOpen(false))}
            </aside>
          </div>
        )}
        <main key={location.pathname} className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex max-w-7xl flex-col gap-30 p-30">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}
