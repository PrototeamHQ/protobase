import { DAY, windowEnd, within } from '../calendar'
import { pick, rngAt } from '../rng'
import type { Org } from '../world'
import type { SeededOrder } from './order'

// Shipped and delivered orders are invoiced; the invoice has the order's id and totals.
export const invoiceFor = (org: Org, ordinal: number, order: SeededOrder) => {
  if (order.status !== 'shipped' && order.status !== 'delivered') return null
  const rand = rngAt(org.seed + 9, ordinal)
  const issuedAt = within(order.createdAt, (1 + Math.floor(rand() * 3)) * DAY, rand)
  const dueAt = issuedAt + pick(rand, [14, 30, 30, 30, 60]) * DAY
  const recent = windowEnd - issuedAt < 2 * DAY
  return {
    id: order.id,
    number: `INV-${new Date(issuedAt).getUTCFullYear()}-${String(ordinal + 1).padStart(6, '0')}`,
    status: order.paid ? 'paid' : dueAt < windowEnd ? 'overdue' : recent && rand() < 0.5 ? 'draft' : 'sent',
    issuedAt,
    dueAt,
    createdAt: issuedAt,
    updatedAt: within(issuedAt, Math.floor(rand() * 20 * DAY), rand),
  }
}
