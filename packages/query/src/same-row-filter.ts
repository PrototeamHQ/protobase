import { sql, type RawBuilder, type SqlBool } from 'kysely'
import type { CheckedFilter, FieldModel, FilterValue, Literal, ResourceModel } from '@protobase/schema'
import { columnRef, tableSource } from './columns'
import { compileFilter, keyQuery } from './compile-filter'
import type { Db } from './db'
import { lookupReadOf } from './lookup-read'
import { parentKeys } from './parent-keys'
import { readConditions } from './read-conditions'
import { fullModelOf, readsOf, type ParentRead, type Scope } from './scope'

const span = { start: 0, end: 0 }

/** A part of the filter, built once the subqueries it reads are resolved to their values (as text). */
type Part = (resolved: string[][]) => CheckedFilter

const numeric = (field: FieldModel) => field.type === 'integer' || field.type === 'bigint'

// A key or tenant value as a filter literal: a number for integer keys, keeping digits a `number` cannot hold, else text.
// A relation holds the type of the key it points at, so a resolved value is typed by that key.
const literalOf = (value: string, number: boolean): Literal => (number ? { kind: 'number', value: Number(value), raw: value, span } : { kind: 'string', value, span })

const and = (args: CheckedFilter[]): CheckedFilter => (args.length === 1 ? args[0]! : { kind: 'and', args, span })

const literalText = (value: FilterValue) => (value.kind === 'number' ? value.raw : value.kind === 'string' ? value.value : undefined)

/**
 * What a filter's top-level terms fix `field` to: `null` for `field = null`, the keys of `field = <key>` or `field in
 * (<keys>)` as text, or undefined when it fixes nothing there. Every row the filter keeps has one of those values.
 */
const fixedBy = (filter: CheckedFilter | undefined, field: string): string[] | null | undefined => {
  const terms = filter?.kind === 'and' ? filter.args : filter ? [filter] : []
  for (const term of terms) {
    if (term.kind === 'isNull' && term.field.name === field) return null
    if (term.kind === 'compare' && term.op === '=' && term.field.name === field) {
      const text = literalText(term.value)
      if (text !== undefined && !(term.value.kind === 'string' && text.includes('*'))) return [text]
    }
    if (term.kind === 'in' && term.field.name === field) {
      const texts = term.values.map(literalText)
      if (texts.every((text) => text !== undefined)) return texts as string[]
    }
  }
  return
}

/**
 * Keys as the text Postgres writes them back for a key of `type`, so a filter's `02` or upper-case UUID meets the `2` or
 * lower-case UUID a parent's keys resolve to; undefined when one has no spelling to settle on, or the type none.
 */
const asWritten = (keys: string[], type: string): string[] | undefined => {
  const spelled = keys.map((key) => {
    if (type === 'integer' || type === 'bigint') return /^[+-]?\d+$/.test(key) ? BigInt(key).toString() : undefined
    if (type === 'uuid') return key.toLowerCase()
    return type === 'text' ? key : undefined
  })
  return spelled.every((key) => key !== undefined) ? (spelled as string[]) : undefined
}

// A grant can change without a row changing. Never freeze its result into a token, even as a set
// of keys read from a parent, a related record or a lookup.
const lookupNeedsGrant = (field: FieldModel): boolean => {
  const lookup = lookupReadOf(field)
  if (!lookup) return false
  if (needsGrant(lookup.scope)) return true
  const pick = lookup.pick?.source
  return !!pick && ([pick.filter, ...pick.prefer].some((part) => needsGrant(part, part.filter))
    || pick.sort.some(({ field }) => lookupNeedsGrant(field)))
}

const needsGrant = (scope: Scope | undefined, filter?: CheckedFilter): boolean => {
  const hasQuery = (node?: CheckedFilter): boolean => {
    if (!node) return false
    if (keyQuery(node)) return true
    if (node.kind === 'and' || node.kind === 'or') return node.args.some(hasQuery)
    if (node.kind === 'not') return hasQuery(node.arg)
    return 'field' in node && lookupNeedsGrant(node.field)
  }
  return hasQuery(filter) || hasQuery(scope?.rowFilter) || hasQuery(scope?.within)
    || !!scope?.anyOf?.some((one) => needsGrant(one))
    || !!scope?.parents?.flatMap(readsOf).some(({ parent, related, among: named }) => {
      const page = related?.page
      return !!named?.reads.some((each) => needsGrant(each.parent.scope)) || needsGrant(parent?.scope, related?.filter) || (page?.limit !== undefined && page.keys.some(({ field }) => lookupNeedsGrant(field)))
    })
}

/**
 * The read's filter with every condition that reads another row (a parent the caller must read, a `related()` term, a
 * lookup field) resolved to the values it holds now, so the rest only reads the row itself: what a subscriber of the
 * read checks each changed row against. Undefined for a search over a lookup field, a read that depends on a grant or
 * one that reads every tenant or rows of none.
 */
export const sameRowPlan = (model: ResourceModel, scope: Scope | undefined, filter: CheckedFilter | undefined, fields?: readonly string[]) => {
  if (scope?.everyTenant || scope?.withoutTenant || scope?.anyOf) return
  if (needsGrant(scope, filter) || fields?.some((name) => model.fields[name]?.lookup && lookupNeedsGrant(model.fields[name]!))) return
  const full = fullModelOf(model, scope)
  const subqueries: RawBuilder<unknown>[] = []
  const pending = (query: RawBuilder<unknown>) => subqueries.push(query) - 1
  // No row has a null primary key, so this term holds for none: `in()` with no values, which the syntax has no form of.
  const none: CheckedFilter = { kind: 'isNull', field: full.fields[full.primaryKey[0]!]!, span }
  const among = (field: FieldModel, values: string[], number: boolean): CheckedFilter => (values.length === 0 ? none : { kind: 'in', field, values: values.map((value) => literalOf(value, number)), span })

  // A term on a lookup field holds when the row's link is among the keys of the linked records that hold it, as compiled.
  const lookupTerm = (node: Extract<CheckedFilter, { field: FieldModel }>): Part | undefined => {
    const read = lookupReadOf(node.field)
    if (!read) return () => node
    const held = node.kind === 'isNull' ? sql<SqlBool>`${columnRef(read.value)} is not null` : compileFilter(read.model, { ...node, field: read.value } as CheckedFilter)
    const matched = read.match.nullable ? [sql<SqlBool>`${columnRef(read.match)} is not null`] : []
    const index = pending(sql`select ${columnRef(read.match)} from ${tableSource(read.model)} where ${sql.join([...read.conditions, ...matched, held], sql` and `)}`)
    return (resolved) => {
      const keys = resolved[index]!
      const linked = among(read.link, keys, numeric(read.match) || numeric(read.link))
      if (node.kind !== 'isNull') return linked
      // A row that links to nothing has an empty lookup, as compiled, which `not in` alone leaves unknown
      const unlinked: CheckedFilter = { kind: 'not', arg: linked, span }
      return read.link.nullable && keys.length > 0 ? { kind: 'or', args: [{ kind: 'isNull', field: read.link, span }, unlinked], span } : unlinked
    }
  }

  const walk = (node: CheckedFilter): Part | undefined => {
    if (node.kind === 'and' || node.kind === 'or') {
      const args = node.args.map(walk)
      if (args.some((arg) => arg === undefined)) return
      return (resolved) => ({ kind: node.kind, args: args.map((arg) => arg!(resolved)), span })
    }
    if (node.kind === 'not') {
      const arg = walk(node.arg)
      return arg && ((resolved) => ({ kind: 'not', arg: arg(resolved), span }))
    }
    if (node.kind === 'search') return model.search?.some((name) => model.fields[name]?.lookup) ? undefined : () => node
    return lookupTerm(node)
  }

  // A NOT related() keeps the rows without a key too, which `not in` alone leaves unknown
  const without = (field: FieldModel, within: CheckedFilter): CheckedFilter => {
    const unlinked: CheckedFilter = { kind: 'not', arg: within, span }
    return field.nullable ? { kind: 'or', args: [{ kind: 'isNull', field, span }, unlinked], span } : unlinked
  }

  const parent = (read: ParentRead): Part | undefined => {
    // Each row names its own parent, of any resource, which no fixed set of keys says
    if (read.among) return
    const across = read.related?.across
    if (across) {
      const there = across.reads.map(({ value, read: own }) => ({ value: String(value), part: parent(own) }))
      return (resolved) => ({ kind: 'or', args: there.map(({ value, part }) => and([among(across.tenant, [value], numeric(across.tenant)), part!(resolved)])), span })
    }
    if (!read.parent) return () => (read.field.nullable && !read.related ? { kind: 'isNull', field: read.field, span } : none)
    const fixedText = read.related ? undefined : fixedBy(filter, read.field.name)
    // The filter keeps only rows without a parent here, which the filter itself already says.
    if (fixedText === null) return () => ({ kind: 'isNull', field: read.field, span })
    // Keys spelled another way than Postgres writes them, or of a type with no one spelling, narrow nothing.
    const written = fixedText && asWritten(fixedText, read.parent.items ?? read.parent.key.type)
    const fixed = written && new Set(written)
    const subfilter = read.related?.filter ? [compileFilter(read.related.model, read.related.filter)] : []
    const index = pending(parentKeys(read.parent, read.related?.page, [...readConditions(read.parent.model, read.parent.scope), ...subfilter]))
    return (resolved) => {
      const keys = read.parent!.items ? read.parent!.items === 'integer' || read.parent!.items === 'bigint' : numeric(read.parent!.key)
      // The filter keeps the rows of these parents alone: of them, only those the caller reads count.
      const readable = fixed ? resolved[index]!.filter((key) => fixed.has(key)) : resolved[index]!
      const within = among(read.field, readable, keys)
      if (read.related?.negated) return without(read.field, within)
      return read.field.nullable && !read.related && !fixed ? { kind: 'or', args: [{ kind: 'isNull', field: read.field, span }, within], span } : within
    }
  }

  const tenant = (): Part[] => {
    const name = full.tenant ?? model.tenant
    if (!name) return []
    const field = full.fields[name]!
    if (scope?.tenantValues) return [() => among(field, scope.tenantValues!.map(String), numeric(field))]
    if (scope?.tenantValue === undefined) throw new Error(`Resource "${model.name}" is tenant-scoped; pass scope.tenantValue`)
    // `in`, not `=`, which reads a `*` in text as a wildcard
    return [() => among(field, [String(scope.tenantValue)], numeric(field))]
  }

  const softDelete = full.softDelete ?? model.softDelete
  const parts = [
    ...(softDelete ? [(): CheckedFilter => ({ kind: 'isNull', field: full.fields[softDelete]!, span })] : []),
    ...tenant(),
    ...[scope?.rowFilter, scope?.within, filter].filter((node) => node !== undefined).map(walk),
    ...(scope?.parents ?? []).map(parent),
  ]
  if (parts.some((part) => part === undefined)) return
  return { subqueries, build: (resolved: string[][]) => (parts.length === 0 ? undefined : and(parts.map((part) => part!(resolved)))) }
}

/**
 * What a read keeps to as one filter on the row alone: its soft delete, tenant, row filter and parents (`readConditions`)
 * and `filter`, with each subquery among them read once, all in one statement, in `trx`, so with its snapshot. Undefined
 * for a read that keeps no row out, `false` when a part cannot be made to read the row alone.
 */
export const sameRowFilter = async (trx: Db, model: ResourceModel, scope: Scope | undefined, filter: CheckedFilter | undefined, fields?: readonly string[]) => {
  const planned = sameRowPlan(model, scope, filter, fields)
  if (!planned) return false
  if (planned.subqueries.length === 0) return planned.build([])
  const columns = planned.subqueries.map((query, i) => sql`array(select v::text from (${query}) as s(v) where v is not null) as ${sql.id(`s${i}`)}`)
  const { rows } = await sql<Record<string, string[]>>`select ${sql.join(columns)}`.execute(trx)
  return planned.build(planned.subqueries.map((_, i) => rows[0]![`s${i}`]!))
}
