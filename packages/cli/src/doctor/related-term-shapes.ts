import { printFilter, type FilterExpr, type RelatedFilter, type ResourceModel } from '@protobase/schema'
import { splitRelated, type RelatedTerm } from '@protobase/schema/internal'
import type { ReadShape } from './read-shape'
import { all, anyOf, noneOf, configFilter, configSort, sortText } from './shape-filters'
import { fitSlots } from './slot-samples'

// A list read's `related()` terms, which the API answers with a read of its own of the records each ties to.

/** A filter's terms ANDed at the top, `related()` ones apart: the rest as the index rule reads it, the related field as `in()`, or its NOT. */
export const judged = (model: ResourceModel, ast: FilterExpr | undefined) => {
  if (!ast) return { terms: [] as RelatedTerm[] }
  const { terms, rest } = splitRelated(ast)
  const fields = terms.flatMap((term) => (model.fields[term.field.path[0]!] ? [(term.negated ? noneOf : anyOf)(model.fields[term.field.path[0]!]!)] : []))
  return { terms, filter: all([rest && configFilter(model, printFilter(fitSlots(rest, model))), ...fields]) }
}

/** The records a `related()` term reads, as a list of them, which selects its key, and the terms nested in it. */
export const relatedTermShapes = (term: RelatedFilter, models: Record<string, ResourceModel>, from: string): ReadShape[] => {
  const model = models[term.resource]
  if (!model) return []
  const { terms, filter } = judged(model, term.filter)
  const sort = configSort(model, term.orderBy)
  const key = model.fields[term.key]
  // A JSON list of keys is read whole, with no index on it
  const selects = key && key.type !== 'json' ? key : undefined
  const params = [...(term.filter ? [`filter=${printFilter(term.filter)}`] : []), ...(sort ? [`order_by=${sortText(sort)}`] : [])]
  const shape: ReadShape = { resource: model.name, request: `GET /${model.name}${params.length > 0 ? `?${params.join('&')}` : ''}`, from: `${from} related ${term.resource}.${term.key}`, query: { ...(filter && { filter }), ...(sort && { sort }), ...(selects && { selects }) } }
  return [shape, ...terms.flatMap((nested) => relatedTermShapes(nested, models, from))]
}
