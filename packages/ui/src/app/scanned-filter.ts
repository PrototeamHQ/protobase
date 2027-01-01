import { createWhere, printFilter } from '@protobase/schema'
import { bothFilters } from './relation-choices'

const where = createWhere()

/** The records, of those `offered` matches, whose field `by` is exactly the scanned code: `in()`, as `=` reads a `*` in it as a wildcard. */
export const scannedFilter = (by: string, code: string, offered?: string) => bothFilters(offered, printFilter(where.in(by, [code])))
