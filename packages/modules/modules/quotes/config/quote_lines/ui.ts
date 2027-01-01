import { view } from '@protobase/schema'
import { amountIn, type QuoteMoney } from '../money'
import type { quoteLines } from './data'

export const quoteLinesViewIn = (money: QuoteMoney) => view<typeof quoteLines>('quote_lines')
  .nav({ hidden: true })
  .names({ singular: 'Quote line', plural: 'Quote lines' })
  .fields((r) => ({ quantity: r.quantity.format('signed'), unit_price: amountIn(money)(r.unit_price), line_total: amountIn(money)(r.line_total) }))
  .list((r) => ({ columns: [r.position, r.description, r.quantity, r.unit_price, r.line_total] }))
