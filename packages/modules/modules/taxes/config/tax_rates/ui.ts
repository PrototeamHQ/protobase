import { view } from '@protobase/schema'
import type { taxRates } from './data'

export const taxRatesView = view<typeof taxRates>('tax_rates')
  .title((r) => r.name)
  .names({ singular: 'Tax rate', plural: 'Tax rates' })
  .icon('percent')
  .fields((r) => ({
    name: r.name.help('What the rate is called, such as Standard or Reverse charge.'),
    rate: r.rate.label('Percentage').format('percent'),
    is_default: r.is_default.label('Default').help('New invoices take this rate unless another is picked. One rate can be the default.'),
  }))
  .list((r) => ({ columns: [r.name, r.rate, r.is_default], sort: [[r.name, 'asc']] }))
