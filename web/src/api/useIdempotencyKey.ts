import { useCallback, useRef } from 'react'
import { newIdempotencyKey } from './client'

/**
 * Uma chave por intenção do usuário (spec 05 §6.1): a retentativa do mesmo envio reaproveita a chave;
 * mudar o conteúdo ou concluir a ação gera outra, para não cair em `*_IDEMPOTENCY_KEY_CONFLICT`.
 */
export function useIdempotencyKey() {
  const current = useRef<{ key: string; fingerprint: string } | null>(null)

  const keyFor = useCallback((payload: unknown): string => {
    const fingerprint = JSON.stringify(payload ?? null)
    if (!current.current || current.current.fingerprint !== fingerprint) {
      current.current = { key: newIdempotencyKey(), fingerprint }
    }
    return current.current.key
  }, [])

  const reset = useCallback(() => {
    current.current = null
  }, [])

  return { keyFor, reset }
}
