import { columnRef, inKeyQuery, parentCondition } from '@protobase/query'
import { checkFilter, type FieldPath, type FilterExpr, type RelatedFilter } from '@protobase/schema'
import { mapRelated, relatedTarget, relatedTerms } from '@protobase/schema/internal'
import { sql, type SqlBool } from 'kysely'
import type { Entry, Registry } from './registry'
import { trusted } from './trusted-model'
import type { Session } from './types'

const fieldOf = (entry: Entry, { path }: FieldPath) => (path.length === 1 && Object.hasOwn(entry.model.fields, path[0]!) ? entry.model.fields[path[0]!] : undefined)

/**
 * The two fields a `related()` term of a role's filter matches, and the resource it reads; or what is wrong with it, as
 * text, when one does not exist or they do not hold keys of one resource.
 */
export const relatedFields = (entry: Entry, find: Registry['find'], term: RelatedFilter) => {
  const target = find(term.resource)
  if (!target) return `related() names the resource "${term.resource}", which the app does not have`
  const field = fieldOf(entry, term.field)
  if (!field) return `related() names the field "${term.field.path.join('.')}", which ${entry.name} does not have`
  const key = fieldOf(target, { ...term.field, path: [term.key] })
  if (!key) return `related() names the field "${term.key}", which ${target.name} does not have`
  const shared = relatedTarget(entry.model, field)
  if (shared === undefined || shared !== relatedTarget(target.model, key)) {
    return `related() matches ${entry.name}.${field.name} with ${target.name}.${key.name}, which do not point at the same resource`
  }
  return { field, key, target }
}

// A caller who works in no organization cannot be answered about records of one, at any depth of the term.
const needsTenant = (find: Registry['find'], term: RelatedFilter) =>
  [term, ...(term.filter ? relatedTerms(term.filter) : [])].some(({ resource }) => find(resource)?.model.tenant)

/**
 * The condition a `related()` term of a role's filter puts on the resource's records: `field` is among the keys of the
 * related records that meet its subfilter, read in the caller's tenant and without soft-deleted ones. The filter is the
 * app's own, so it reads them whatever the caller may read of that resource. A record without a value in `field` is
 * related to none, so a negated term keeps it.
 */
export const relatedRecords = (entry: Entry, find: Registry['find'], session: Session) => (term: RelatedFilter): FilterExpr => {
  const fields = relatedFields(entry, find, term)
  if (typeof fields === 'string') throw new Error(`A role's filter on ${entry.name} is invalid: ${fields}`)
  const { field, key, target } = fields
  const { model } = target
  const checked = term.filter && checkFilter(trusted(model), mapRelated(term.filter, relatedRecords(target, find, session)))
  if (checked && !checked.ok) throw new Error(`The role filter's related() on "${term.resource}" is invalid: ${checked.errors[0]!.message}`)
  return inKeyQuery(field.name, () => {
    // Unknown rather than false, which a negated term would turn into every record.
    if (session.tenant === undefined && needsTenant(find, term)) return sql<SqlBool>`null::boolean`
    const scope = { ...(model.tenant && { tenantValue: session.tenant }), fullModel: model }
    // Null keys would make a negated term unknown for every record.
    const filter = key.nullable ? { kind: 'and' as const, args: [{ kind: 'present' as const, field: key, span: term.span }, ...(checked ? [checked.filter] : [])], span: term.span } : checked?.filter
    const within = parentCondition({ field, parent: { model, key, scope }, related: { model, ...(filter && { filter }) } })
    // Null is unknown among some keys and false among none, so a negated term would depend on what else is related.
    return field.nullable ? sql<SqlBool>`(${columnRef(field)} is not null and ${within})` : within
  })
}
