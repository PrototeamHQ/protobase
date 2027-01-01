import { f, resource } from '@protobase/schema'

/** core.countries */
export const countries = resource('countries')
  .table('core.countries')
  .fields({
    code: f.text().filterable().sortable(),
    name: f.text(),
    eu_member: f.boolean().default(false),
  })
  .primaryKey((r) => r.code)
