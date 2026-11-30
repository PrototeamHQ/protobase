import { sql, type Expression, type SqlBool } from 'kysely'
import type { Deps } from './deps'
import { isDatabaseError } from './error-handler'
import { rankPairs, ranksAboveDependency } from './rank-after'
import type { RequestAccess } from './request-access'
import { columnId } from './sql-parts'
import { checkNone, ranksAbove, writtenColumn } from './write-checks'

const atOrAbove = (dependent: Expression<unknown>, depended: Expression<unknown>) =>
  sql<SqlBool>`(${dependent} is not null and ${depended} is not null and ${dependent} <= ${depended})`

// A key as the API shows it: 64-bit integers and numerics as text, as the driver gives them
const shown = (value: Expression<unknown>) =>
  sql`case when pg_typeof(${value}) in ('bigint'::regtype, 'numeric'::regtype) then to_json(${value}::text) else to_json(${value}) end`

/**
 * The check a write batch makes after a write of the position's rank by a resource with `after` (`checkRankAfter` in
 * SQL): the written record (`noteWrittenKey`) must not newly rank at or above a record it depends on, or one of those at
 * or below it. `before` is its rank as read, null for a new record; a pair out of order already stays as it is. A
 * refused write fails with `ranksAbove`, the pair in its detail (`rankRefusal`).
 */
export const rankCheck = (deps: Deps, access: RequestAccess, before: unknown) => {
  const { full, entry } = access
  if (!full.position?.after) return []
  const moved = writtenColumn(entry.model, columnId(full.fields[full.primaryKey[0]!]!))
  const was = (key: Expression<unknown>, now: Expression<unknown>) => sql`case when ${key} = ${moved} then ${before} else ${now} end`
  const newly = sql<SqlBool>`${atOrAbove(sql`x.dependent_rank`, sql`x.depended_rank`)} and not ${atOrAbove(was(sql`x.dependent`, sql`x.dependent_rank`), was(sql`x.depended`, sql`x.depended_rank`))}`
  const pair = sql`json_build_object('record', ${shown(sql`x.dependent`)}, 'dependsOn', ${shown(sql`x.depended`)})::text`
  return checkNone(ranksAbove, sql<string | null>`(select ${pair} from (${rankPairs(deps, access, full.position.field, moved)}) as x where ${newly} limit 1)`)
}

/** The 409 of a write `rankCheck` refused, from the pair in the error's detail. */
export const rankRefusal = (access: RequestAccess, error: unknown) => {
  if (!isDatabaseError(error) || error.code !== ranksAbove) throw new Error('Not a refusal of rankCheck')
  const pair = JSON.parse((error as { detail?: string }).detail!) as { record: unknown; dependsOn: unknown }
  return ranksAboveDependency(access, pair.record, pair.dependsOn)
}
