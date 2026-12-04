import { checkFilter as check } from 'aip-parsers/filter'
import type { CheckedFilter, FilterError, FilterExpr, ResourceModel } from '../model'
import { checkAgainstModel } from './check-model'
import { lift } from './lift'
import { schemaOf } from './profile'

/** What `checkFilter` gives: the filter with each field resolved to its model, or the errors. */
export type CheckResult =
  | {
      /** The filter is valid for the resource. */
      ok: true
      /** The filter, each field resolved to the resource's field model. */
      filter: CheckedFilter
    }
  | {
      /** The filter is not valid for the resource. */
      ok: false
      /** Each problem, with where it is in the text. */
      errors: FilterError[]
    }

/** How `checkFilter` checks a lookup's filter. */
export type CheckOptions = {
  /** The resource whose record a lookup's filter reads `{{name}}` of (`RowValue`). */
  row?: ResourceModel
}

// The library compares fields with written values only; a comparison with `{{name}}` is checked by the model pass, so the
// library sees its field alone
const withoutRows = (node: FilterExpr): FilterExpr => {
  switch (node.kind) {
    case 'and':
    case 'or':
      return { ...node, args: node.args.map(withoutRows) }
    case 'not':
      return { ...node, arg: withoutRows(node.arg) }
    case 'compare':
      return node.value.kind === 'row' ? { kind: 'present', field: node.field, span: node.span } : node
    default:
      return node
  }
}

/**
 * Validates against the resource: the library checks fields, aliases, filterability, enum
 * values, operators and function signatures; the model pass then checks the value formats the
 * library cannot know (decimal, bigint, uuid, date, ...), traversal, search fields and a lookup's `{{name}}`.
 */
export const checkFilter = (model: ResourceModel, ast: FilterExpr, { row }: CheckOptions = {}): CheckResult => {
  const traversal = checkAgainstModel(model, ast, row)
  if (!traversal.ok && traversal.errors.some((e) => e.code === 'unsupported-traversal')) return traversal
  const generic = check(lift(withoutRows(ast)), schemaOf(model))
  if (!generic.ok) return { ok: false, errors: generic.errors }
  return checkAgainstModel(model, ast, row)
}
