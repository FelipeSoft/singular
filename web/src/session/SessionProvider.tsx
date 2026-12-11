import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ApiError, newIdempotencyKey, onUnauthorized } from '../api/client'
import { getCurrentSession, login, logout } from '../api/auth'
import { SessionContext, type SessionContextValue, type SessionState } from './session-context'

const MAX_TIMEOUT_MS = 2_147_483_647
/** Margem de tolerância para pequenas diferenças de relógio entre navegador e servidor. */
const CLOCK_SKEW_TOLERANCE_MS = 5_000

/**
 * Sessão (spec 05 §4): `GET /auth/me` ao abrir, login seguido de `/auth/me`, logout com chave de
 * idempotência, e fim da sessão em qualquer `401 UNAUTHORIZED` ou ao passar de `expiresAt`.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const logoutKey = useRef<string | null>(null)
  const signingInRef = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    getCurrentSession(controller.signal)
      .then((session) => setState({ status: 'authenticated', session }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        if (error instanceof ApiError && error.status === 401) {
          setState((prev) => (prev.status === 'authenticated' ? prev : { status: 'anonymous', reason: 'initial' }))
        } else {
          setState({
            status: 'error',
            error: error instanceof ApiError ? error : new ApiError({ status: 0, code: 'UNEXPECTED_ERROR' }),
          })
        }
      })
    return () => controller.abort()
  }, [attempt])

  useEffect(() => {
    onUnauthorized(() => {
      if (signingInRef.current) return
      setState((prev) => (prev.status === 'authenticated' ? { status: 'anonymous', reason: 'expired' } : prev))
    })
    return () => onUnauthorized(null)
  }, [])

  const expiresAt = state.status === 'authenticated' ? state.session.expiresAt : null
  useEffect(() => {
    if (!expiresAt) return
    const parsedTime = new Date(expiresAt).getTime()
    if (Number.isNaN(parsedTime)) return

    const remaining = parsedTime - Date.now()
    // Se o relógio local estiver levemente adiantado em relação ao servidor, não derruba a sessão imediatamente.
    if (remaining <= -CLOCK_SKEW_TOLERANCE_MS) return

    const delay = Math.min(Math.max(remaining, 1_000), MAX_TIMEOUT_MS)
    const timer = window.setTimeout(() => {
      setState((prev) => (prev.status === 'authenticated' ? { status: 'anonymous', reason: 'expired' } : prev))
    }, delay)
    return () => window.clearTimeout(timer)
  }, [expiresAt])

  const signIn = useCallback(async (email: string, password: string) => {
    signingInRef.current = true
    try {
      await login(email, password)
      const session = await getCurrentSession()
      setState({ status: 'authenticated', session })
    } finally {
      signingInRef.current = false
    }
  }, [])

  const signOut = useCallback(async () => {
    logoutKey.current ??= newIdempotencyKey()
    try {
      await logout(logoutKey.current)
    } catch (error) {
      // Sessão já encerrada no servidor: o resultado para quem clicou em "Sair" é o mesmo.
      // Outra falha mantém a chave: o próximo clique em "Sair" é retentativa do mesmo envio.
      if (!(error instanceof ApiError && error.status === 401)) throw error
    }
    logoutKey.current = null
    setState({ status: 'anonymous', reason: 'signed-out' })
  }, [])

  const retry = useCallback(() => {
    setState({ status: 'loading' })
    setAttempt((n) => n + 1)
  }, [])

  const value = useMemo<SessionContextValue>(() => ({ state, signIn, signOut, retry }), [state, signIn, signOut, retry])
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}