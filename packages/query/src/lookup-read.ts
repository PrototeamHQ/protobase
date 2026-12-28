import type { Expression, RawBuilder, SqlBool } from 'kysely'
import type { CheckedFilter, FieldModel, ResourceModel } from '@protobase/schema'
import type { ParentRead, Scope } from './scope'
import type { SortKey } from './sort-key'

/** A filter of a picking lookup on the linked records: checked against their full model, its `related()` terms as reads. */
export type PickFilter = { filter?: CheckedFilter; parents: readonly ParentRead[] }

/**
 * How a lookup picks one of the linked records matched with a record (`.lookup()` with `through`, `filter`, `prefer`
 * or `sort`): those that hold `filter`, the first holding an earlier `prefer`, then in `sort` order, which ends with the
 * linked key. `rows` are the fields of the record it is picked for that `{{name}}` reads.
 */
export type LookupPick = { filter: PickFilter; prefer: PickFilter[]; sort: SortKey[]; rows: FieldModel[] }

/**
 * A pick as its grouped query reads it, keeping its source for live dependency checks: what the linked records hold to be
 * picked from (`where`, with the caller's scope on them), the order picking within each group after its fields
 * (`order`), and the fields of the record each group stands for (`rows`: the link first, then those `{{name}}` reads).
 */
export type CompiledPick = { source: LookupPick; where: Expression<SqlBool>[]; order: RawBuilder<unknown>[]; rows: FieldModel[] }

/**
 * How one read reads a lookup field: the linked resource's full model and the caller's scope on it with the conditions
 * it keeps to, the linked field it shows (`value`), the linked record's field matched (`match`: its key, or the
 * relation that points at this record) and this record's field matched with it (`link`: the relation, or this record's
 * key), and with `pick` how it picks one of many. It holds the caller's scope, so it is only on the model a query runs
 * against, never on one sent to the caller.
 */
export type LookupRead = {
  model: ResourceModel
  scope: Scope
  conditions: Expression<SqlBool>[]
  value: FieldModel
  match: FieldModel
  link: FieldModel
  pick?: CompiledPick
}

type ReadLookup = FieldModel & { lookupRead?: LookupRead }

/** The lookup field as this read reads it. */
export const withLookupRead = (field: FieldModel, read: LookupRead): FieldModel => ({ ...field, lookupRead: read }) as ReadLookup

/**
 * How this read reads the field when it is a lookup field. A lookup field of a model the server did not resolve for a
 * caller has no read, which is a bug of the caller's code, not of the request: it throws.
 */
export const lookupReadOf = (field: FieldModel): LookupRead | undefined => {
  if (!field.lookup) return
  const read = (field as ReadLookup).lookupRead
  if (!read) throw new Error(`Lookup field "${field.name}" is read without the caller's access to its linked record`)
  return read
}
