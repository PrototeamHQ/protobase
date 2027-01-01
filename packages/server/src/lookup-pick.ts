import { effectiveSort, type LookupPick, type ParentRead, type PickFilter, type Scope } from '@protobase/query'
import { checkFilter, checkOrderBy, type CheckedFilter, type FieldModel, type FilterExpr, type RelatedFilter, type ResolvedAccess, type ResourceModel, type SortSpec } from '@protobase/schema'
import { parsePick, picksOne, relatedTarget, splitRelated, type RelatedTerm } from '@protobase/schema/internal'

// A picking lookup's `filter`, `prefer` and `sort` are the app's own, so like an access rule they may read any field of
// the linked resource but an encrypted one, and its lookup fields that read the one record there is. `{{name}}` reads
// a field of the lookup's own resource, and a `related()` term another resource, which is read as the caller lists it.

type Find = (name: string) => ResourceModel | undefined

/** A `related()` term of a pick's filter, checked: `field` of the linked records is among `key` of `target`'s that hold `filter`. */
export type PickTerm = { field: FieldModel; target: ResourceModel; key: FieldModel; filter?: CheckedFilter }

/** One of a pick's filters, checked: what the linked records must hold, and its `related()` terms. */
export type CheckedPickFilter = { filter?: CheckedFilter; terms: PickTerm[] }

/** A picking lookup's filters and order, checked against the linked resource as `linked` holds it. */
export type CheckedPick = { filter: CheckedPickFilter; prefer: CheckedPickFilter[]; sort: SortSpec }

const trusted = (model: ResourceModel, sortable = false): ResourceModel => ({
  ...model,
  fields: Object.fromEntries(Object.entries(model.fields).map(([name, field]) => [name, { ...field, filterable: !field.encrypted, ...(sortable && { sortable: !field.encrypted }) }])),
})

const fieldOf = (model: ResourceModel, name: string | undefined) => (name !== undefined && Object.hasOwn(model.fields, name) ? model.fields[name] : undefined)

const checkTerm = (row: ResourceModel, linked: ResourceModel, term: RelatedTerm, find: Find, problems: string[]): PickTerm | undefined => {
  const at = `related(${term.field.path.join('.')}, ${term.resource}.${term.key})`
  const refuse = (problem: string) => {
    problems.push(`${at} ${problem}`)
    return undefined
  }
  const target = find(term.resource)
  const field = term.field.path.length === 1 ? fieldOf(linked, term.field.path[0]) : undefined
  const key = target && fieldOf(target, term.key)
  if (!target || !field || !key) return refuse('names a resource or field the app does not have')
  const targetOf = relatedTarget(linked, field)
  if (targetOf === undefined || targetOf !== relatedTarget(target, key)) return refuse('compares keys of different resources')
  if (term.negated) return refuse("stands under NOT, which a lookup's related() does not (not implemented)")
  if (term.orderBy !== undefined || term.limit !== undefined) return refuse("reads a page, which a lookup's related() does not (not implemented)")
  if (!term.filter) return { field, target, key }
  if (splitRelated(term.filter).terms.length > 0) return refuse("holds another related(), which a lookup's does not (not implemented)")
  const checked = checkFilter(trusted(target), term.filter, { row })
  if (!checked.ok) return refuse(`has a filter that does not check: ${checked.errors[0]!.message}`)
  return { field, target, key, filter: checked.filter }
}

const checkPart = (row: ResourceModel, linked: ResourceModel, ast: FilterExpr | undefined, at: string, find: Find, problems: string[]): CheckedPickFilter => {
  if (!ast) return { terms: [] }
  const { terms, rest } = splitRelated(ast)
  const found: string[] = []
  const checked = rest && checkFilter(trusted(linked), rest, { row })
  if (checked && !checked.ok) found.push(checked.errors[0]!.message)
  const picked = terms.flatMap((term) => checkTerm(row, linked, term, find, found) ?? [])
  problems.push(...found.map((problem) => `${at}: ${problem}`))
  return { ...(checked?.ok && { filter: checked.filter }), terms: picked }
}

/**
 * The lookup's filters and order checked against `linked`, the linked resource with the lookup fields they may read
 * among its fields, or what is wrong with them. `row` is the lookup's own resource, whose fields `{{name}}` reads.
 */
export const checkPick = (row: ResourceModel, field: FieldModel, linked: ResourceModel, find: Find): { pick: CheckedPick; problems: string[] } => {
  const { pick: parsed, problems } = parsePick(field.lookup!)
  const readable = { ...linked, fields: Object.fromEntries(Object.entries(linked.fields).filter(([, linkedField]) => !linkedField.lookup || !picksOne(linkedField.lookup))) }
  const filter = checkPart(row, readable, parsed.filter, 'filter', find, problems)
  const prefer = parsed.prefer.map((ast, i) => checkPart(row, readable, ast, `prefer[${i}]`, find, problems))
  const sorted = checkOrderBy(trusted(readable, true), parsed.sort)
  if (!sorted.ok) problems.push(`sort: ${sorted.errors[0]!.message}`)
  return { pick: { filter, prefer, sort: sorted.ok ? sorted.sort : [] }, problems }
}

// Every `{{name}}` of a checked filter
const rowNames = (node: CheckedFilter | undefined): string[] => {
  if (!node) return []
  if (node.kind === 'and' || node.kind === 'or') return node.args.flatMap(rowNames)
  if (node.kind === 'not') return rowNames(node.arg)
  return node.kind === 'compare' && node.value.kind === 'row' ? [node.value.field] : []
}

/** The fields of the lookup's own resource a checked pick reads with `{{name}}`, each once. */
export const pickRowNames = (pick: CheckedPick) =>
  [...new Set([pick.filter, ...pick.prefer].flatMap((part) => [...rowNames(part.filter), ...part.terms.flatMap((term) => rowNames(term.filter))]))]

// A relation's key is in the column `.columns()` names, which may differ from the field's own
const stored = (field: FieldModel): FieldModel => (field.relation ? { ...field, column: field.relation.columns[0]! } : field)

/** The caller's access on a resource a `related()` term reads: what they may do, its full model, the fields they see and their scope. */
export type TermAccess = { resolved: ResolvedAccess; full: ResourceModel; model: ResourceModel; scope: Scope }

// A term reads the caller's list of its resource, keys they read only; without one the pick is not theirs to read
const parentsOf = async (part: CheckedPickFilter, accessOf: (resource: string, key: string) => Promise<TermAccess | undefined>): Promise<PickFilter | undefined> => {
  const parents: ParentRead[] = []
  for (const term of part.terms) {
    const access = await accessOf(term.target.name, term.key.name)
    if (!access?.resolved.operations.list || !Object.hasOwn(access.model.fields, term.key.name)) return
    const key = stored(access.full.fields[term.key.name]!)
    parents.push({ field: stored(term.field), parent: { model: access.full, key, scope: access.scope }, related: { model: access.full, ...(term.filter && { filter: term.filter }) } })
  }
  return { ...(part.filter && { filter: part.filter }), parents }
}

/**
 * How the caller reads a picking lookup: `linked` is the linked resource as they read it, the lookup fields among its
 * fields, and `readable` the lookup's own resource as they see it. Undefined when they cannot read all it depends on:
 * a field `{{name}}` reads, a linked lookup field its filters read, or a resource a `related()` term lists.
 */
export const pickRead = async (row: ResourceModel, readable: ResourceModel, field: FieldModel, linked: ResourceModel, find: Find, accessOf: (resource: string, key: string) => Promise<TermAccess | undefined>): Promise<LookupPick | undefined> => {
  const { pick, problems } = checkPick(row, field, linked, find)
  if (problems.length > 0) return
  const names = pickRowNames(pick)
  if (!names.every((name) => Object.hasOwn(readable.fields, name))) return
  const filter = await parentsOf(pick.filter, accessOf)
  const prefer: PickFilter[] = []
  for (const part of pick.prefer) {
    const read = await parentsOf(part, accessOf)
    if (!read) return
    prefer.push(read)
  }
  if (!filter) return
  return { filter, prefer, sort: effectiveSort(trusted(linked, true), pick.sort), rows: names.map((name) => stored(row.fields[name]!)) }
}
