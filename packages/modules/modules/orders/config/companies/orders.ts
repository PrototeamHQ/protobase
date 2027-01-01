import { extendResource, l } from '@protobase/schema'
import type { OrderMoney } from '../money'

/** A company's orders, on its own page, with the currency of each when the app fixes none. */
export const companyOrdersIn = ({ currency }: OrderMoney) => extendResource('companies', {
  layout: () => [l.related('Orders', { resource: 'orders', field: 'company_id', columns: ['number', 'status', 'created_at', 'total', ...(currency === undefined ? ['currency_code'] : [])] })],
})
