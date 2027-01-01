import { view } from '@protobase/schema'
import { amountIn, type InvoiceMoney } from '../money'
import type { invoiceLines } from './data'

export const invoiceLinesViewIn = (money: InvoiceMoney) => view<typeof invoiceLines>('invoice_lines')
  .nav({ hidden: true })
  .names({ singular: 'Invoice line', plural: 'Invoice lines' })
  .fields((r) => ({ quantity: r.quantity.format('signed'), unit_price: amountIn(money)(r.unit_price), line_total: amountIn(money)(r.line_total) }))
  .list((r) => ({ columns: [r.position, r.description, r.quantity, r.unit_price, r.line_total] }))
