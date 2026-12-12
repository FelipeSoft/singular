import { useCallback, useEffect, useState } from 'react'
import { ApiError, isAbortError } from './client'

interface LoadState<T> {
  load: (signal: AbortSignal) => Promise<T>
  token: number
  data?: T
  error?: ApiError
}

/**
 * Leitura de uma página (spec 05 §6.4): busca ao montar e quando `load` muda (memorize com `useCallback`),
 * cancela a anterior e ignora o cancelamento, que não é falha de rede.
 */
export function useLoad<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [token, setToken] = useState(0)
  const [state, setState] = useState<LoadState<T> | null>(null)
  const [last, setLast] = useState<T | undefined>(undefined)

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
      .then((data) => {
        setState({ load, token, data })
        setLast(data)
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return
        setState({
          load,
          token,
          error: error instanceof ApiError ? error : new ApiError({ status: 0, code: 'UNEXPECTED_ERROR' }),
        })
      })
    return () => controller.abort()
  }, [load, token])

  const current = state !== null && state.load === load && state.token === token
  const reload = useCallback(() => setToken((value) => value + 1), [])

  return {
    loading: !current,
    data: current ? state.data : undefined,
    /** Último resultado bom, para não esvaziar a tela enquanto recarrega. */
    last,
    error: current ? state.error : undefined,
    reload,
  }
}
