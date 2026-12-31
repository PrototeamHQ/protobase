import { sql, type Expression, type SqlBool } from 'kysely'
import type { CheckedFilter, FieldModel, ResourceModel, SortSpec } from '@protobase/schema'
import { QueryError } from './errors'
import type { SortKey } from './sort-key'

/**
 * Who is asking, and which rows they may see.
 * - `tenantValue`: models with a `tenant` column only ever see rows of this value.
 * - `tenantValues`: instead, rows of any of these values, for a list across the caller's tenants; `rowFilter` then ties
 *   each tenant to its own access. An empty list sees no rows.
 * - `everyTenant`: instead, rows of every tenant and of none, for a reader whose role is granted that by name; `rowFilter`
 *   still applies.
 * - `anyOf`: instead, rows within any of these scopes; `parents` and `within` beside it narrow them all. See `scopeOfAny`.
 * - `rowFilter`: a filter from access rules, ANDed in before the user's filter. It is checked against the FULL model,
 *   so it may use hidden or non-filterable columns the user's own (restricted) model does not expose.
 * - `parents`: the relations whose record each row belongs to (`.parent(fk, 'read')`), keeping the rows whose parent the
 *   caller reads; ANDed in with `rowFilter`.
 * - `within`: a filter on the read itself that no method drops, as a facet drops the caller's terms on its field: a list
 *   under a record keeps to that record.
 * - `fullModel`: that full model. Soft delete, tenant and `rowFilter` resolve against it; everything the user
 *   supplies (filter, sort, columns, fields) resolves against the model argument. Defaults to the model argument.
 */
export type Scope = { tenantValue?: string | number; tenantValues?: readonly (string | number)[]; everyTenant?: true; anyOf?: readonly Scope[]; rowFilter?: CheckedFilter; parents?: readonly ParentRead[]; within?: CheckedFilter; fullModel?: ResourceModel }

/**
 * A relation whose parent the caller must read for a row to be seen: `field` of the full model, and the parent's full
 * model, key and the caller's scope on it; without `parent` the caller reads no parent, so only a null `field` is seen.
 * With `related` it is a `related()` term of the caller's filter instead: a null `field` is not seen, `filter`, checked
 * against `model`, the resource as the caller sees it, narrows what is read, and `page` keeps to one page of it. A
 * `negated` one keeps the other rows instead, those with a null `field` among them. In a list across tenants, `across`
 * holds the term as the caller reads it in each, their own included, for the rows of that tenant alone, and in every
 * tenant, for the rows of the others and of none. A parent's `items` says its `key` is a JSON list of keys, read as that Postgres type.
 */
export type ParentRead = {
  field: FieldModel
  parent?: { model: ResourceModel; key: FieldModel; items?: KeyItemType; scope: Scope }
  related?: { model: ResourceModel; filter?: CheckedFilter; page?: RelatedPage; negated?: true; across?: RelatedAcross }
}

/**
 * A `related()` term in each tenant a list reads: the listed model's `tenant` field, and the read for each value of it.
 * The one without a `value` is for the rows no other read names the tenant of.
 */
export type RelatedAcross = { tenant: FieldModel; reads: ReadonlyArray<{ value?: string | number; read: ParentRead }> }

/** The reads a parent or a `related()` term is made of: one for each tenant in a list across them, else itself. */
export const readsOf = (read: ParentRead): readonly ParentRead[] => read.related?.across?.reads.map((there) => there.read) ?? [read]

const holdsAll = ({ everyTenant, rowFilter, parents }: Scope) => everyTenant === true && !rowFilter && !parents?.length

/**
 * One scope for the rows of the same resource within any of these: the one that keeps nothing out, when there is one,
 * so the read names no tenant.
 */
export const scopeOfAny = (scopes: readonly [Scope, ...Scope[]]): Scope => {
  if (scopes.length === 1) return scopes[0]
  const all = scopes.find(holdsAll)
  return all ?? { anyOf: scopes, ...(scopes[0].fullModel && { fullModel: scopes[0].fullModel }) }
}

/** The Postgres types a JSON list's keys are read as. */
export type KeyItemType = 'integer' | 'bigint' | 'uuid' | 'text'

/**
 * One page of a `related()` term's records, as a list reads it: `sort` as the caller asked for it, `keys` that sort with
 * the primary key breaking ties, at most `limit` rows, after the row whose sort values are `after` when there is one.
 */
export type RelatedPage = { sort?: SortSpec; keys: SortKey[]; limit?: number; after?: Array<string | null> }

export const fullModelOf = (model: ResourceModel, scope?: Scope) => scope?.fullModel ?? model

/**
 * `tenant = value`, or `tenant in (values)`, for tenant models, and nothing for a scope on every tenant; throws when the
 * scope is missing, so a forgotten scope never leaks rows.
 */
export const tenantCondition = (model: ResourceModel, scope?: Scope): Expression<SqlBool> | undefined => {
  const full = fullModelOf(model, scope)
  const tenant = full.tenant ?? model.tenant
  if (!tenant || scope?.everyTenant) return undefined
  const field = Object.hasOwn(full.fields, tenant) ? full.fields[tenant] : undefined
  // The tenant is a column of the table, never a lookup field
  const column = sql<unknown>`${sql.id('t', field?.column ?? tenant)}`
  if (scope?.tenantValues) {
    if (scope.tenantValues.length === 0) return sql<SqlBool>`false`
    return sql<SqlBool>`${column} in (${sql.join(scope.tenantValues)})`
  }
  if (scope?.tenantValue === undefined) {
    throw new QueryError('missing_tenant', `Resource "${model.name}" is tenant-scoped; pass scope.tenantValue`)
  }
  return sql<SqlBool>`${column} = ${scope.tenantValue}`
}
