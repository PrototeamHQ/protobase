import { sql, type QueryResult } from 'kysely'
import type { CheckedFilter, ResourceModel } from '@protobase/schema'
import { baseQuery } from './base-query'
import type { Db } from './db'
import type { Scope } from './scope'
import { assertFilterRequirements } from './filter-requirements'
import { toNumber } from './numbers'

/** The query that counts the rows matching `filter`, no further than `limit`; `countOf` reads its answer. */
export const countUpToQuery = (db: Db, model: ResourceModel, limit: number, filter?: CheckedFilter, scope?: Scope) => {
  const found = baseQuery(db, model, filter, scope).select(sql`1`.as('one')).limit(limit).as('found')
  return db.selectFrom(found).select(sql<string>`count(*)::text`.as('n'))
}

/** The count a `countUpToQuery` answered. */
export const countOf = (result: QueryResult<unknown>) => toNumber((result.rows[0] as { n: string }).n)

/** How many rows match, counting no further than `limit`: enough to tell a few rows from many without a full count. */
export const countUpTo = async (db: Db, model: ResourceModel, limit: number, filter?: CheckedFilter, scope?: Scope) => {
  await assertFilterRequirements(db, filter, scope)
  return countOf(await db.executeQuery(countUpToQuery(db, model, limit, filter, scope)))
}
