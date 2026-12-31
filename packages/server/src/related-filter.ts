import { keyQuery, shownWhereOf, withShownWhere, type ParentRead } from '@protobase/query'
import { parseFilter, checkFilter, type FieldModel, type FieldPath, type FilterError, type FilterExpr, type ReaderValues, type RelatedFilter, type ResourceModel } from '@protobase/schema'
import { relatedErrors, relatedTarget, splitRelated, type RelatedTerm } from '@protobase/schema/internal'
import { filterProblem } from './filter-input'
import { HttpProblem } from './problem'
import { relatedAcross, termsOf } from './related-across'
import { readerOf } from './reader-values'
import { keyItemType, termPage } from './related-term-page'
import { ownScope, requestAccess, trusted, type RequestAccess } from './request-access'
import { outsideTenant } from './tenant'

const usage = 'Use related(field, resource.field, (filter)), with relations to one resource on both sides, or a JSON list of its keys as the second'

// The same answer whether the resource does not exist or is hidden, whether its key is or the two fields do not meet,
// and for each the same as a field of the filter that does not exist: a refusal tells nothing of what is there.
const unknownTarget = ({ resource, key, span }: RelatedFilter) =>
  filterProblem('filter', [{ code: 'unknown-field', message: `Unknown field "${resource}.${key}"`, hint: usage, span } satisfies FilterError])

const checkedField = (model: ResourceModel, field: FieldPath, span: RelatedFilter['span']) => {
  const checked = checkFilter(model, { kind: 'present', field, span })
  if (!checked.ok) return { errors: checked.errors }
  if (checked.filter.kind !== 'present') throw new Error('Not implemented: checkFilter keeps the kind of the filter it checks')
  return { field: checked.filter.field }
}

/**
 * The caller's access on the resource, undefined whenever they cannot list it. A rule on it failing for this caller's id
 * says it exists, so that counts as unlisted too, and no tenant does as for a `read` parent.
 */
export const listAccess = async (access: RequestAccess, resource: string) => {
  const entry = access.deps.registry.find(resource)
  if (!entry || outsideTenant(entry, access.session)) return undefined
  const via = await requestAccess(access.deps, entry, access.session).catch((error: unknown) => {
    if (error instanceof HttpProblem && error.slug === 'owner-id-mismatch') return undefined
    throw error
  })
  return via?.resolved.operations.list && !outsideTenant(entry, access.session, via.resolved) ? via : undefined
}

// A term as one more read of the scope: the caller's list of the resource, in the organization of `access`, on the page
// it names, and nothing else. A JSON `key` lists keys of the resource `field` points at, so only `field` names it.
const relatedRead = async (access: RequestAccess, model: ResourceModel, term: RelatedTerm, reader: ReaderValues): Promise<ParentRead> => {
  const via = await listAccess(access, term.resource)
  if (!via) throw unknownTarget(term)
  const field = checkedField(model, term.field, term.span)
  if (field.errors) throw filterProblem('filter', field.errors)
  const key = checkedField(via.model, { kind: 'field', path: [term.key], span: term.span }, term.span)
  if (key.errors) throw unknownTarget(term)
  const target = relatedTarget(model, field.field)
  const list = key.field.type === 'json'
  const items = list && target !== undefined ? keyItemType(access.deps.registry.find(target)) : undefined
  if (target === undefined || (list ? !items : target !== relatedTarget(via.model, key.field))) throw unknownTarget(term)
  const { filter, parents } = await checkedTerms(via, via.model, term.filter, reader)
  const own = ownScope(via)
  const scope = { ...own, parents: [...(own.parents ?? []), ...parents] }
  const page = termPage(via.model, term, filter, scope)
  // Each as stored, but on the rows alone that show the caller its value
  const shown = (stored: ResourceModel, seen: FieldModel) => withShownWhere(stored.fields[seen.name]!, shownWhereOf(seen))
  return {
    field: shown(access.full, field.field),
    parent: { model: via.full, key: shown(via.full, key.field), ...(items && { items }), scope },
    related: { model: via.model, ...(filter && { filter }), ...(page && { page }), ...(term.negated && { negated: term.negated }) },
  }
}

// Each term as a read under `access`, in turn so a refusal is always the first's.
const relatedReads = async (access: RequestAccess, model: ResourceModel, terms: RelatedTerm[], reader: ReaderValues) => {
  const reads: ParentRead[] = []
  for (const term of terms) reads.push(await relatedRead(access, model, term, reader))
  return reads
}

// A filter without its `related()` terms, checked, and those terms as reads. `reader` fills in each `@user.<name>`, the
// same in every organization the terms are read in.
const checkedTerms = async (access: RequestAccess, model: ResourceModel, ast: FilterExpr | undefined, reader: ReaderValues) => {
  if (!ast) return { filter: undefined, parents: [] }
  const { terms, rest } = splitRelated(ast)
  const checked = rest && checkFilter(model, rest, { reader })
  if (checked && !checked.ok) throw filterProblem('filter', checked.errors)
  return { filter: checked?.filter, parents: await relatedReads(access, model, terms, reader) }
}

/**
 * The caller's filter of a list-style read, checked against `model`, and the scope the read runs in. Each `related()`
 * term ANDed at the top of it, or its NOT, becomes one more read of that scope, so it may do only what the caller could
 * do in two steps: list the resource with the subfilter, then filter on the keys. In a list across organizations each
 * term reads every one of them under the caller's access there (`relatedAcross`). `within` is what the server narrows
 * the read by, such as the record a list stands under, read the same way but kept apart from the caller's own limits and
 * from what a facet drops. Each `@user.<name>` in either is filled in from the session.
 */
export const readFilter = async (access: RequestAccess, model: ResourceModel, full: ResourceModel, source?: string, maxLength?: number, within?: FilterExpr) => {
  const parsed = source?.trim() ? parseFilter(source, maxLength ? { maxLength } : {}) : undefined
  if (parsed && !parsed.ok) throw filterProblem('filter', parsed.errors)
  const shape = parsed?.ast ? relatedErrors(parsed.ast) : []
  if (shape.length > 0) throw filterProblem('filter', shape)
  const reader = readerOf(access.session)
  const { filter, parents } = await checkedTerms(access, model, parsed?.ast, reader)
  // An internal key query names the indexed primary key even when public filters cannot.
  const kept = await checkedTerms(access, within && keyQuery(within) ? trusted(model) : model, within, reader)
  const terms = [parsed?.ast, within].flatMap(termsOf)
  const scope = await relatedAcross(access, full, [...parents, ...kept.parents], { terms, readIn: (there) => relatedReads(there, there.model, terms, reader) })
  return { filter, scope: { ...scope, ...(kept.filter && { within: kept.filter }) } }
}
