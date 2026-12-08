import { z } from 'zod'

/** Listagens paginadas (ADR-020, spec 05 §6.3). */
export const paginationMetaSchema = z.object({
  page: z.number().int(),
  limit: z.number().int(),
  total: z.number().int(),
})

export const paginated = <T extends z.ZodType>(item: T) => z.object({ data: z.array(item), meta: paginationMetaSchema })

export type PaginationMeta = z.infer<typeof paginationMetaSchema>
export interface Paginated<T> {
  data: T[]
  meta: PaginationMeta
}
