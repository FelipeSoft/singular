import { createContext, useContext } from 'react'
import type { ApiError } from '../api/client'
import type { CurrentSession } from '../api/auth'

export type SessionState =
  | { status: 'loading' }
  | { status: 'anonymous'; reason: 'initial' | 'expired' | 'signed-out' }
  | { status: 'error'; error: ApiError }
  | { status: 'authenticated'; session: CurrentSession }

export interface SessionContextValue {
  state: SessionState
  signIn(email: string, password: string): Promise<void>
  signOut(): Promise<void>
  retry(): void
}

export const SessionContext = createContext<SessionContextValue | null>(null)

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext)
  if (!value) throw new Error('useSession precisa estar dentro do SessionProvider')
  return value
}

/** Atalho para telas que só existem com sessão (dentro do AppShell). */
export function useCurrentUser(): CurrentSession['user'] {
  const { state } = useSession()
  if (state.status !== 'authenticated') throw new Error('useCurrentUser fora de uma sessão autenticada')
  return state.session.user
}
