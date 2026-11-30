import { CompiledQuery, type QueryResult } from 'kysely'
import type { Db } from './db'

export type PlanNode = {
  'Node Type': string
  'Plan Rows': number
  'Relation Name'?: string
  Schema?: string
  Plans?: PlanNode[]
}

/** The statement that plans a compiled query without executing it (EXPLAIN, never ANALYZE; VERBOSE adds each relation's schema). */
export const explainQuery = (compiled: { sql: string; parameters: readonly unknown[] }) =>
  CompiledQuery.raw(`EXPLAIN (VERBOSE, FORMAT JSON) ${compiled.sql}`, [...compiled.parameters])

/** The plan an `explainQuery` answered. */
export const planOf = (result: QueryResult<unknown>) => {
  const output = (result.rows[0] as Record<string, unknown>)['QUERY PLAN']
  const parsed = (typeof output === 'string' ? JSON.parse(output) : output) as Array<{ Plan: PlanNode }>
  return parsed[0]!.Plan
}

export const explainPlan = async (db: Db, compiled: { sql: string; parameters: readonly unknown[] }) => planOf(await db.executeQuery(explainQuery(compiled)))

export const walkPlan = (node: PlanNode): PlanNode[] => [node, ...(node.Plans ?? []).flatMap(walkPlan)]
