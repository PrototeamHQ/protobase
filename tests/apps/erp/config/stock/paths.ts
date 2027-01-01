import { extendResource, f } from '@protobase/schema'

/** Where a location lies in its warehouse, as an `ltree` path such as `ams_01.zone_a.aisle_01.bin_3`. */
export const locationPaths = extendResource('locations', {
  fields: { path: f.text().readOnly().optional().filterable() },
  columns: (field) => [field('path')],
})
