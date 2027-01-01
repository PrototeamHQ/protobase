import { f, resource } from '@protobase/schema'

/** core.currencies */
export const currencies = resource('currencies')
  .table('core.currencies')
  .fields({
    code: f.text().filterable().sortable(),
    name: f.text(),
    symbol: f.text(),
    decimals: f.integer().default(2),
  })
  .primaryKey((r) => r.code)
