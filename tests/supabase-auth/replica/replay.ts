import type pg from 'pg'
import type { Run } from '../recording'
import { substituter, type Context } from './substitute'

// A recorded action played back as Supabase Auth ran it: its statements, in order, on a connection as
// supabase_auth_admin, whose search path finds its unqualified tables in auth.

const query = (client: pg.Client, sql: string, params: unknown[]) => client.query(sql, params.length > 0 ? params : undefined)

/** Runs the statements of the recorded action `runs` on `context`. */
export const replay = async (client: pg.Client, runs: [Run, Run], context: Context) => {
  const params = substituter(runs, context)
  for (const [index, statement] of runs[0].statements.entries()) await query(client, statement.sql, params(index))
}

/**
 * The user the recorded action `runs` would act on, as the first of its statements that selects a user by their
 * email or id finds them on `context`, or undefined when it finds none.
 */
export const lookUp = async (client: pg.Client, runs: [Run, Run], context: Context) => {
  const [{ statements, context: recorded }] = runs
  const index = statements.findIndex(({ sql, params }) => sql.startsWith('SELECT users.') && params.some((param) => param === recorded.email || param === recorded.userId))
  if (index < 0) throw new Error('The recorded action selects no user by their email or id')
  const { rows } = await query(client, statements[index]!.sql, substituter(runs, context)(index))
  return rows[0] as Record<string, any> | undefined
}
