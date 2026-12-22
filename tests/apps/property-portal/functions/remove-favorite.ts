import { defineFunction } from '@protobase/server'

// POST /api/functions/remove-favorite { listing_id }: takes the listing off the member's favorites, when they saved it.
// `records` acts as the caller, so it finds and deletes only their own favorite.
export default defineFunction({ capability: 'favorites.delete.own' }, async (request, { records }) => {
  const { listing_id } = (await request.json()) as { listing_id: number | string }
  const saved = await records.list('favorites', { filter: `listing_id = ${Number(listing_id)}`, page_size: 1, fields: ['id'] })
  const favorite = saved.items[0]
  if (favorite) await records.delete('favorites', String(favorite.id))
  return Response.json({})
})
