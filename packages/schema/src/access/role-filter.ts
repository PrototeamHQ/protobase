import { fillReader } from '../filter/reader'
import type { FilterExpr, RelatedFilter } from '../model'
import type { AccessContext } from './types'

/** The filter with each of its own `related()` terms replaced; those in a term's subfilter are of that term's resource. */
export const mapRelated = (node: FilterExpr, replace: (term: RelatedFilter) => FilterExpr): FilterExpr => {
  switch (node.kind) {
    case 'and':
    case 'or':
      return { ...node, args: node.args.map((arg) => mapRelated(arg, replace)) }
    case 'not':
      return { ...node, arg: mapRelated(node.arg, replace) }
    case 'related':
      return replace(node)
    default:
      return node
  }
}

/** The `related()` terms of a filter, those in the subfilters of others included. */
export const relatedTerms = (filter: FilterExpr): RelatedFilter[] => {
  const terms: RelatedFilter[] = []
  mapRelated(filter, (term) => {
    terms.push(term, ...(term.filter ? relatedTerms(term.filter) : []))
    return term
  })
  return terms
}

/**
 * A role's filter for one caller: `@user.<name>` is what the context says of them, and each `related()` term the
 * condition the server makes of it.
 */
export const roleFilterFor = (filter: FilterExpr, { user, organization, relatedRecords }: AccessContext): FilterExpr => {
  const reader = { id: user?.id, roles: user?.roles ?? [], organization_id: organization?.id }
  return mapRelated(fillReader(filter, reader), (term) => {
    if (!relatedRecords) throw new Error(`The role filter's related() on "${term.resource}" needs the server, which reads its records`)
    return relatedRecords(term)
  })
}
