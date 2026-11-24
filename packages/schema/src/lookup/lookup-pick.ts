import { parseFilter } from '../filter/parse'
import { parseOrderBy } from '../filter/order-by'
import { relatedErrors } from '../filter/related'
import type { FilterExpr, OrderByItem } from '../model'
import type { Lookup } from './lookup'

/** A lookup's `filter`, `prefer` and `sort` parsed: the filters may hold `related()` terms and `{{name}}` (`RowValue`). */
export type ParsedPick = { filter?: FilterExpr; prefer: FilterExpr[]; sort: OrderByItem[] }

const parsedFilter = (text: string, at: string, problems: string[]) => {
  const parsed = parseFilter(text, { rowFields: true })
  const errors = parsed.ok && parsed.ast ? relatedErrors(parsed.ast) : parsed.errors
  if (!parsed.ast && errors.length === 0) problems.push(`${at} is empty`)
  for (const error of errors) problems.push(`${at} "${text}": ${error.message}`)
  return errors.length === 0 ? parsed.ast : undefined
}

/** The lookup's `filter`, `prefer` and `sort` parsed, or what keeps them from parsing. */
export const parsePick = (lookup: Lookup): { pick: ParsedPick; problems: string[] } => {
  const problems: string[] = []
  const filter = lookup.filter === undefined ? undefined : parsedFilter(lookup.filter, 'filter', problems)
  const prefer = (lookup.prefer ?? []).flatMap((text, i) => parsedFilter(text, `prefer[${i}]`, problems) ?? [])
  const sort = (lookup.sort ?? []).flatMap((text, i) => {
    const parsed = parseOrderBy(text)
    for (const error of parsed.errors) problems.push(`sort[${i}] "${text}": ${error.message}`)
    return parsed.ok ? parsed.items : []
  })
  return { pick: { ...(filter && { filter }), prefer, sort }, problems }
}
