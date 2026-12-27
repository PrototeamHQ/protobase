import { sql, type RawBuilder } from 'kysely'
import { z } from 'zod'

export const peoplePageSize = 50
const idLength = 200
const maxIds = 100
// A JSON escape takes at most six characters per code unit.
const idsJsonLength = maxIds * (idLength * 6 + 3) + 1

export const peoplePageQuery = z.object({
  page: z.literal('true').optional(),
  q: z.string().max(100).optional(),
  after: z.string().min(1).max(idLength).optional(),
  ids: z.string().max(idsJsonLength).transform((value, ctx) => {
    try {
      return JSON.parse(value) as unknown
    } catch {
      ctx.addIssue({ code: 'custom', message: 'ids must be a JSON array' })
      return z.NEVER
    }
  }).pipe(z.array(z.string().min(1).max(idLength)).max(maxIds)).optional(),
})

/** Match every word of a name, ignoring case. Wildcard characters typed by the caller are literal. */
export const peopleNameMatches = (name: RawBuilder<unknown>, query: string) => {
  const words = query.trim().split(/\s+/).filter(Boolean)
  return sql.join(words.map((word) => sql`and ${name} ilike ${`%${word.replace(/[\\%_]/g, '\\$&')}%`}`), sql` `)
}
