import { DAY } from '../calendar'
import { int, pick, rngAt } from '../rng'
import type { Org } from '../world'
import type { SeededOrder } from './order'

/** Every fifth order started as a quote, which has the order's id, customer and lines. */
export const quoteFor = (org: Org, ordinal: number, order: SeededOrder) => {
  if (ordinal % 5 !== 0) return null
  const rand = rngAt(org.seed + 13, ordinal)
  const issuedAt = order.createdAt - int(rand, 1, 14) * DAY
  return {
    id: order.id,
    number: `QUO-${new Date(issuedAt).getUTCFullYear()}-${String(ordinal / 5 + 1).padStart(6, '0')}`,
    status: 'accepted',
    issuedAt,
    validUntil: issuedAt + pick(rand, [14, 30, 30]) * DAY,
  }
}
