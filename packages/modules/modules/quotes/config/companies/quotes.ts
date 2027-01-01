import { extendResource, l } from '@protobase/schema'
import type { QuoteMoney } from '../money'

/** A company's quotes, on its own page, with the currency of each when the app fixes none. */
export const companyQuotesIn = ({ currency }: QuoteMoney) => extendResource('companies', {
  layout: () => [l.related('Quotes', { resource: 'quotes', field: 'company_id', columns: ['number', 'status', 'issued_at', 'valid_until', 'total', ...(currency === undefined ? ['currency_code'] : [])] })],
})
