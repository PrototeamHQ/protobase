import { sql, type Expression, type SqlBool } from 'kysely'
import { lookupReadOf, readableLink, scopeOfAny, withLookupRead, withShownWhere, type Scope } from '@protobase/query'
import type { FieldModel, ResourceModel } from '@protobase/schema'

/** A resource's full model with the scopes in which the caller reads it, none when they may not; undefined for no resource of the app. */
export type ReadableIn = (resource: string) => Promise<{ model: ResourceModel; scopes: readonly Scope[] } | undefined>

const linkCondition = async ({ resource, columns }: NonNullable<FieldModel['relation']>, readableIn: ReadableIn) => {
  const linked = await readableIn(resource)
  const [first, ...rest] = linked?.scopes ?? []
  if (!linked || !first) return sql<SqlBool>`false`
  if ([first, ...rest].some((scope) => !readableLink(columns, linked.model, scope))) return
  return readableLink(columns, linked.model, scopeOfAny([first, ...rest]))
}

// The columns that tell which row it is and which organization it is in, which a list cannot do without.
const alwaysShown = ({ fields, primaryKey, tenant }: ResourceModel) =>
  [...primaryKey, ...(tenant ? [tenant] : [])].map((name) => (Object.hasOwn(fields, name) ? fields[name]!.column : name))

const shownLink = async (model: ResourceModel, field: FieldModel, readableIn: ReadableIn, own?: Expression<SqlBool>): Promise<FieldModel> => {
  if (alwaysShown(model).includes(field.column)) return field
  const relations = Object.values(model.fields).flatMap(({ relation }) => (relation?.columns.includes(field.column) ? [relation] : []))
  const conditions = (await Promise.all(relations.map((relation) => linkCondition(relation, readableIn)))).flatMap((condition) => condition ?? [])
  if (conditions.length === 0) return field
  const linked = sql<SqlBool>`${sql.join(conditions, sql` and `)}`
  // A row of no organization makes `own` null
  return withShownWhere(field, own ? sql<SqlBool>`(${own} or ${linked}) is true` : sql<SqlBool>`(${linked})`)
}

/**
 * These fields of `model` as a read of every organization shows them: one that holds a key of a linked record, a
 * relation or what a lookup shows of one, is empty where the caller may not read that record, so the list never tells
 * its id. The rows that hold `own`, of the organization the session works in, show theirs as everywhere else.
 */
export const withShownLinks = async (model: ResourceModel, fields: Record<string, FieldModel>, readableIn: ReadableIn, own?: Expression<SqlBool>): Promise<Record<string, FieldModel>> =>
  Object.fromEntries(await Promise.all(Object.entries(fields).map(async ([name, field]) => {
    const read = lookupReadOf(field)
    if (!read) return [name, await shownLink(model, field, readableIn, own)] as const
    return [name, withLookupRead(field, { ...read, value: await shownLink(read.model, read.value, readableIn) })] as const
  })))
