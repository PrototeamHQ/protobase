import { sql } from 'kysely'
import type { ReaderCompute } from '@protobase/schema'

/**
 * Whether each listing of a page is among the reader's favorites, in one query for the whole page; never for a visitor,
 * who has no favorites.
 */
export const isFavorite: ReaderCompute<boolean> = async (listings, { caller, db }) => {
  const ids = listings.map((listing) => String(listing.id))
  if (caller.anonymous || ids.length === 0) return ids.map(() => false)
  const { rows } = await sql<{ listing_id: string }>`select listing_id::text from members.favorites where user_id = ${caller.id} and listing_id in (${sql.join(ids.map((id) => sql`${id}::bigint`))})`.execute(db)
  const saved = new Set(rows.map((row) => row.listing_id))
  return ids.map((id) => saved.has(id))
}
