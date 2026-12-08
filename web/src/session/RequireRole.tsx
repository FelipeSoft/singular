import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import type { Role } from '../api/auth'
import { ForbiddenPage } from '../pages/system/ForbiddenPage'
import { useSession } from './session-context'

/** Sem sessão vai ao login guardando a rota de origem (spec 05 §4). */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { state } = useSession()
  const location = useLocation()
  if (state.status !== 'authenticated') {
    const reason = state.status === 'anonymous' ? state.reason : 'initial'
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search, reason }} />
  }
  return children
}

/** Rota fora do perfil mostra "sem permissão" (spec 05 §4). */
export function RequireRole({ roles, children }: { roles: readonly Role[]; children: ReactNode }) {
  const { state } = useSession()
  if (state.status !== 'authenticated') return null
  if (!roles.includes(state.session.user.role)) return <ForbiddenPage />
  return children
}
