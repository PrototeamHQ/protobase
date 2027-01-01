import { view } from '@protobase/schema'
import { amountIn, type OrderMoney } from '../money'
import type { orderLines } from './data'

export const orderLinesViewIn = (money: OrderMoney) => view<typeof orderLines>('order_lines')
  .nav({ hidden: true })
  .names({ singular: 'Order line', plural: 'Order lines' })
  .fields((r) => ({ quantity: r.quantity.format('signed'), unit_price: amountIn(money)(r.unit_price), line_total: amountIn(money)(r.line_total) }))
  .list((r) => ({ columns: [r.position, r.description, r.quantity, r.unit_price, r.line_total] }))
