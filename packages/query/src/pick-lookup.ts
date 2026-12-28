import { sql, type Expression, type RawBuilder, type SelectQueryBuilder, type SqlBool } from 'kysely'
import type { FieldModel, ResourceModel } from '@protobase/schema'
import { columnRef, pickedValues } from './columns'
import { compileFilter } from './compile-filter'
import type { Db } from './db'
import { pageAlias, pickedAlias } from './internal-aliases'
import { lookupReadOf, type CompiledPick, type LookupPick, type LookupRead, type PickFilter } from './lookup-read'
import { orderTerm } from './order'
import { parentCondition } from './read-conditions'

// A picking lookup reads, for many records at once, one linked record each: one grouped query over the records
// (`pickedValues`), never one query per record. A list reads it for its page, after the page.

type AnySelect = SelectQueryBuilder<any, any, any>

const holds = (model: ResourceModel, { filter, parents }: PickFilter): Expression<SqlBool>[] =>
  [...(filter ? [compileFilter(model, filter)] : []), ...parents.map(parentCondition)]

const all = (conditions: Expression<SqlBool>[]) => (conditions.length === 0 ? sql<SqlBool>`true` : sql<SqlBool>`${sql.join(conditions, sql` and `)}`)

/**
 * The pick as its grouped query reads it, on the linked table aliased `t`: the caller's scope on it (`conditions`)
 * and `filter`, then a record holding an earlier `prefer` first (a filter unknown for it does not hold), then `sort`.
 */
export const compilePick = (model: ResourceModel, link: FieldModel, conditions: Expression<SqlBool>[], pick: LookupPick): CompiledPick => ({
  source: pick,
  where: [...conditions, ...holds(model, pick.filter)],
  order: [...pick.prefer.map((prefer) => sql`(${all(holds(model, prefer))}) is true desc`), ...pick.sort.map((key) => orderTerm(key))],
  rows: [link, ...pick.rows.filter((field) => field.name !== link.name)],
})

/** A picking lookup a list reads: the field's name and how it reads it. */
export type PagePick = { name: string; read: LookupRead & { pick: CompiledPick } }

/** The picking lookups among `fields`, which a list reads for its whole page at once. */
export const pagePicks = (fields: FieldModel[]): PagePick[] =>
  fields.flatMap((field) => {
    const read = lookupReadOf(field)
    return read?.pick ? [{ name: field.name, read: { ...read, pick: read.pick } }] : []
  })

/** The column a page selects a field a pick depends on as, so the picks can read it again from the page. */
export const pageRowAlias = (field: FieldModel) => `__pb_row_${field.name}`

/** What the page selects of the fields its picks depend on, each once. */
export const pageRowSelections = (picks: PagePick[]) => {
  const fields = new Map(picks.flatMap(({ read }) => read.pick.rows).map((field) => [field.name, field]))
  return [...fields.values()].map((field) => sql`${columnRef(field)}`.as(pageRowAlias(field)))
}

/**
 * The rows of `page`, which selects `pageRowSelections(picks)`, with each pick's value under its field's name, in
 * `order` (terms on the page's columns). Each pick is one grouped query over the distinct rows of the page, joined to
 * it; a row without a link has nothing to pick.
 */
export const withPicks = (db: Db, page: AnySelect, picks: PagePick[], order: RawBuilder<unknown>[]) => {
  let query = db.with(pageAlias, () => page).selectFrom(pageAlias).selectAll(pageAlias)
  picks.forEach(({ name, read }, i) => {
    const alias = `__pb_pick${i}`
    const [link, ...rest] = read.pick.rows
    const rows = sql`select distinct ${sql.join(read.pick.rows.map((field) => sql`${sql.id(pageAlias, pageRowAlias(field))} as ${sql.id(field.name)}`))} from ${sql.id(pageAlias)}`
    const same = [
      sql<SqlBool>`${sql.id(alias, link!.name)} = ${sql.id(pageAlias, pageRowAlias(link!))}`,
      ...rest.map((field) => sql<SqlBool>`${sql.id(alias, field.name)} is not distinct from ${sql.id(pageAlias, pageRowAlias(field))}`),
    ]
    query = query.leftJoin(sql`(${pickedValues(read, rows)})`.as(alias), (join) => join.on(all(same))).select(sql`${sql.id(alias, pickedAlias)}`.as(name))
  })
  for (const term of order) query = query.orderBy(term)
  return query
}
