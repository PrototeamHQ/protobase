import { view } from '@protobase/schema'
import type { numberSeries } from './data'

export const numberSeriesView = view<typeof numberSeries>('number_series')
  .title((r) => r.name)
  .names({ singular: 'Number series', plural: 'Number series' })
  .icon('hash')
  .fields((r) => ({
    name: r.name.help('What the series numbers, such as invoices.'),
    prefix: r.prefix.help('What each number starts with, before the year: INV- gives INV-2026-000001.'),
    digits: r.digits.help('Shorter numbers are filled up with zeros to this many digits.'),
    last_number: r.last_number.label('Last number').help('The next record takes the number after it. Raise it to continue a series you numbered elsewhere.'),
  }))
  .list((r) => ({ columns: [r.name, r.year, r.prefix, r.last_number], sort: [[r.name, 'asc']] }))
