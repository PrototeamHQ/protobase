import type { BetterAuthDBSchema } from '@better-auth/core/db'
import type { BetterAuthPlugin, DBAdapter, Where } from 'better-auth'

// The reads the plugin changes: the store's adapter, or the one of a transaction on it.
type Reads = Omit<DBAdapter, 'transaction'>
type Join = NonNullable<Parameters<DBAdapter['findOne']>[0]['join']>
type Row = Record<string, unknown>

// A joined model as the base row reaches it: rows of `model` whose `to` holds the base row's `from`.
type Relation = { key: string; model: string; from: string; to: string; many: boolean; limit: number }

// Better Auth's own default limit of a joined list.
const defaultLimit = 100

/** The relations `join` names from `base`, found by the foreign key between them, as Better Auth finds them. */
export const relationsOf = (tables: BetterAuthDBSchema, base: string, join: Join): Relation[] => {
  const keyOf = (model: string) => (model in tables ? model : Object.keys(tables).find((key) => tables[key]!.modelName === model) ?? model)
  const baseKey = keyOf(base)
  const referencing = (from: string, to: string) => Object.entries(tables[keyOf(from)]?.fields ?? {}).find(([, field]) => field.references && keyOf(field.references.model) === to)
  return Object.entries(join).flatMap(([model, given]) => {
    if (!given) return []
    const limit = typeof given === 'object' && typeof given.limit === 'number' ? given.limit : defaultLimit
    const forward = referencing(model, baseKey)
    if (forward) {
      const [to, field] = forward
      return [{ key: model, model, from: field.references!.field, to, many: to !== 'id' && !field.unique, limit }]
    }
    const backward = referencing(base, keyOf(model))
    if (!backward) throw new Error(`No foreign key joins ${model} to ${base}.`)
    const [from, field] = backward
    return [{ key: model, model, from, to: field.references!.field, many: false, limit: 1 }]
  })
}

/**
 * The adapter with a join Postgres runs as one statement only when it cannot fan out: one to one, or the rows of a single
 * user, such as their accounts. Every other join, such as an organization's members and invitations, reads the base rows
 * first and each relation in its own statement, limited as Better Auth limits it, as one statement would return every
 * pair of their rows before the limit applies.
 */
export const boundJoins = <A extends Reads>(adapter: A, tables: BetterAuthDBSchema): A => {
  const isUser = (model: string) => model === 'user' || tables.user?.modelName === model
  const separate = (model: string, join: Join | undefined) => {
    if (!join || isUser(model)) return
    const relations = relationsOf(tables, model, join)
    return relations.some((relation) => relation.many) ? relations : undefined
  }
  const withSelected = (select: string[] | undefined, relations: Relation[]) => select && [...new Set([...select, ...relations.map((relation) => relation.from)])]
  const attach = async (row: Row, relations: Relation[]) => {
    for (const relation of relations) {
      const value = row[relation.from]
      if (value === null || value === undefined) {
        row[relation.key] = relation.many ? [] : null
        continue
      }
      const where: Where[] = [{ field: relation.to, value: value as string }]
      row[relation.key] = relation.many ? await adapter.findMany({ model: relation.model, where, limit: relation.limit }) : await adapter.findOne({ model: relation.model, where })
    }
    return row
  }
  return {
    ...adapter,
    findOne: async (data) => {
      const relations = separate(data.model, data.join)
      if (!relations) return adapter.findOne(data)
      const { join: _, ...rest } = data
      const row = await adapter.findOne<Row>({ ...rest, select: withSelected(data.select, relations) })
      return row && attach(row, relations)
    },
    findMany: async (data) => {
      const relations = separate(data.model, data.join)
      if (!relations) return adapter.findMany(data)
      const { join: _, ...rest } = data
      const rows = await adapter.findMany<Row>({ ...rest, select: withSelected(data.select, relations) })
      for (const row of rows) await attach(row, relations)
      return rows
    },
  } as A
}

/** Bounds the auth store's joins (see `boundJoins`) on its adapter, also in a transaction. */
export const boundedJoinsPlugin = () =>
  ({
    id: 'protobase-bounded-joins',
    init: (ctx) => {
      const adapter = ctx.adapter
      const bounded: DBAdapter = { ...boundJoins(adapter, ctx.tables), transaction: (callback) => adapter.transaction((trx) => callback(boundJoins(trx, ctx.tables))) }
      return { context: { adapter: bounded } }
    },
  }) satisfies BetterAuthPlugin
