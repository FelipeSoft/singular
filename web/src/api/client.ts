import axios, { AxiosError, type AxiosRequestConfig } from 'axios'
import type { z } from 'zod'
import { messageForCode } from './error-messages'

/** Instância única (spec 05 §6.1). Em desenvolvimento a base é relativa e passa pelo proxy do Vite. */
export const http = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api/v1',
  withCredentials: true,
  timeout: 30_000,
})

http.interceptors.request.use((config) => {
  config.headers.set('X-Correlation-Id', crypto.randomUUID())
  return config
})

export interface FieldViolation {
  field: string
  message: string
}

/** Erro normalizado do RFC 7807 adaptado (spec 05 §7). `message` já está em pt-BR. */
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly correlationId: string | null
  readonly validation: FieldViolation[]
  /** Campos extras do corpo do erro (ex.: `newUpload` no `410 FILE_UPLOAD_EXPIRED`). */
  readonly extensions: Record<string, unknown>

  constructor(params: {
    status: number
    code: string
    correlationId?: string | null
    validation?: FieldViolation[]
    message?: string
    extensions?: Record<string, unknown>
  }) {
    super(params.message ?? messageForCode(params.code, params.status))
    this.name = 'ApiError'
    this.status = params.status
    this.code = params.code
    this.correlationId = params.correlationId ?? null
    this.validation = params.validation ?? []
    this.extensions = params.extensions ?? {}
  }

  /** 5xx e falha de rede: a tela oferece "Tentar de novo" com a mesma chave de idempotência. */
  get retryable(): boolean {
    return this.status === 0 || this.status >= 500
  }
}

interface ProblemBody {
  code?: unknown
  correlationId?: unknown
  validation?: unknown
}

function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error
  if (error instanceof AxiosError) {
    const status = error.response?.status ?? 0
    const body = (error.response?.data ?? {}) as ProblemBody
    const code = typeof body.code === 'string' ? body.code : status === 0 ? 'NETWORK_ERROR' : `HTTP_${status}`
    const correlationId =
      typeof body.correlationId === 'string' ? body.correlationId : (error.response?.headers['x-correlation-id'] as string | undefined) ?? null
    const validation = Array.isArray(body.validation)
      ? body.validation.filter((v): v is FieldViolation => typeof v?.field === 'string' && typeof v?.message === 'string')
      : []
    const reserved = new Set(['code', 'correlationId', 'validation', 'title', 'details', 'status'])
    const extensions = Object.fromEntries(Object.entries(body as Record<string, unknown>).filter(([key]) => !reserved.has(key)))
    return new ApiError({ status, code, correlationId, validation, extensions })
  }
  return new ApiError({ status: 0, code: 'UNEXPECTED_ERROR', message: 'Ocorreu um erro inesperado.' })
}

/** Quem trata o fim de sessão (`401 UNAUTHORIZED` fora do login): registrado pelo SessionProvider. */
let unauthorizedHandler: (() => void) | null = null
export function onUnauthorized(handler: (() => void) | null): void {
  unauthorizedHandler = handler
}

/** Erro com `name === 'AbortError'`, o mesmo que `fetch` usa ao abortar. */
export class RequestAbortedError extends Error {
  constructor() {
    super('Requisição cancelada.')
    this.name = 'AbortError'
  }
}

/**
 * Requisição cancelada pelo `AbortController` (troca de filtro, desmontagem, StrictMode em dev) não é
 * falha de rede: vira um `AbortError` para as telas ignorarem, em vez de "Não foi possível falar com o servidor".
 */
export function isAbortError(error: unknown): boolean {
  return (
    axios.isCancel(error) ||
    (error instanceof Error && (error.name === 'AbortError' || error.name === 'CanceledError'))
  )
}

http.interceptors.response.use(undefined, (error: unknown) => {
  if (isAbortError(error)) return Promise.reject(new RequestAbortedError())
  const apiError = toApiError(error)
  if (apiError.status === 401 && apiError.code === 'UNAUTHORIZED') unauthorizedHandler?.()
  return Promise.reject(apiError)
})

/** Valida a resposta com o esquema do contexto; fora do esquema é erro inesperado (spec 05 §6.1). */
export function parseResponse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data)
  if (!result.success) {
    console.error('Resposta fora do contrato', result.error)
    throw new ApiError({ status: 0, code: 'UNEXPECTED_RESPONSE', message: 'A resposta do servidor veio num formato inesperado.' })
  }
  return result.data
}

/** Uma chave por intenção do usuário, reaproveitada nas retentativas do mesmo envio (ADR-009, ADR-015). */
export function newIdempotencyKey(): string {
  return crypto.randomUUID()
}

export function withIdempotency(key: string, config: AxiosRequestConfig = {}): AxiosRequestConfig {
  return { ...config, headers: { ...config.headers, 'X-Idempotency-Key': key } }
}
