import { sql, type Expression } from 'kysely'
import type { Db } from '@protobase/query'
import { encodeKey } from '@protobase/schema/internal'
import type { Deps } from './deps'
import { checkedFilter } from './filter-input'
import { HttpProblem } from './problem'
import type { RequestAccess } from './request-access'
import { columnId, filterCondition, scopeConditions, tableId, whereClause } from './sql-parts'
import { tenantScope } from './tenant'
import { newlyAbove, type RankPair } from './rank-pairs'

/** A record a write changed, with the rank it had before (`null` for a new one). */
export type Moved = { key: (string | number)[]; before: unknown }

/**
 * The pairs of a record and one it depends on, by the position's `after`, that involve the records `keys` gives (a list
 * of values or a subquery), with their ranks as they are now: a record depended on counts only while it meets the
 * `after`'s `while`.
 */
export const rankPairs = (deps: Deps, access: RequestAccess, field: string, keys: Expression<unknown>) => {
  const { full, entry, session } = access
  const after = full.position!.after!
  const via = deps.registry.find(after.resource)!.model
  const id = columnId(full.fields[full.primaryKey[0]!]!)
  const rank = columnId(full.fields[field]!)
  const from = columnId(via.fields[after.field]!)
  const to = columnId(via.fields[after.key]!)

  const links = [
    ...scopeConditions(via, tenantScope(deps.registry.find(after.resource)!, session)?.tenantValue),
    ...filterCondition(via, checkedFilter(via, after.filter)),
    sql<boolean>`(${from} in (${keys}) or ${to} in (${keys}))`,
  ]
  const tenant = tenantScope(entry, session)?.tenantValue
  const ranked = (pending: boolean) => {
    const conditions = [...scopeConditions(full, tenant), ...(pending ? filterCondition(full, checkedFilter(full, after.while)) : [])]
    return sql`(select ${id} as id, ${rank} as rank from ${tableId(full)} as t${whereClause(conditions)})`
  }
  return sql<RankPair>`select l.dependent, l.depended, d.rank as dependent_rank, p.rank as depended_rank
    from (select ${from} as dependent, ${to} as depended from ${tableId(via)} as t${whereClause(links)}) as l
    join ${ranked(false)} as d on d.id = l.dependent
    join ${ranked(true)} as p on p.id = l.depended`
}

/** The 409 of a write that ranks `dependent` above `depended`, which it depends on. */
export const ranksAboveDependency = (access: RequestAccess, dependent: unknown, depended: unknown) =>
  new HttpProblem(409, 'ranks-above-dependency', 'Conflict', `${access.entry.name} ${dependent} cannot rank above ${depended}, which it depends on`, {
    record: dependent,
    dependsOn: depended,
  })

/**
 * Refuses a write of the resource's position (a create, an update or a reorder) that puts a record at or above a record
 * it depends on, or one of those at or below it (see `PositionAfterModel`), in one query of the pairs that involve the
 * changed records. Pairs out of order before the write do not count, so existing data never blocks a move that did not
 * break it.
 */
export const checkRankAfter = async (trx: Db, deps: Deps, access: RequestAccess, field: string, moved: Moved[]) => {
  const { full } = access
  if (!full.position?.after || full.position.field !== field || moved.length === 0) return
  const { rows } = await rankPairs(deps, access, field, sql.join(moved.map((record) => record.key[0]!))).execute(trx)
  const broken = newlyAbove(rows, new Map(moved.map((record) => [encodeKey(record.key), record.before])))
  if (broken) throw ranksAboveDependency(access, broken.dependent, broken.depended)
}
