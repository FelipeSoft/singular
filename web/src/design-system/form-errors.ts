import type { z } from 'zod'
import { ApiError } from '../api/client'

export type FieldErrors = Record<string, string>

/** Erros por campo a partir do zod do formulário (spec 05 §6.4). */
export function zodFieldErrors(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {}
  for (const issue of error.issues) {
    const key = issue.path.join('.') || 'form'
    out[key] ??= issue.message
  }
  return out
}

/**
 * Erros por campo de um `400 VALIDATION_ERROR` (spec 05 §7). O texto da API vem em inglês, então
 * só aparece quando o campo não tem mensagem local (`localMessages`).
 */
export function apiFieldErrors(error: unknown, localMessages: Record<string, string> = {}): FieldErrors {
  if (!(error instanceof ApiError) || error.validation.length === 0) return {}
  const out: FieldErrors = {}
  for (const v of error.validation) out[v.field] ??= localMessages[v.field] ?? v.message
  return out
}

export function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Ocorreu um erro inesperado.'
}
