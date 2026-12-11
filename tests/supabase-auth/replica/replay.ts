import { isDeepStrictEqual } from 'node:util'
import type pg from 'pg'
import type { Run } from '../recording'
import { substituter, timestampMs, type Context } from './substitute'

// A recorded action played back as Supabase Auth ran it: its statements, in order, on a connection as
// supabase_auth_admin, whose search path finds its unqualified tables in auth.

const query = (client: pg.Client, sql: string, params: unknown[]) => client.query(sql, params.length > 0 ? params : undefined)

const usersUpdatePattern = /^UPDATE "users" AS users SET (.+) WHERE users\.id = \$(\d+)$/
const assignmentPattern = /"(\w+)" = \$(\d+)/g

/** Whether `stored`, as pg reads a column of auth.users, is the value `written` as a statement's parameter. */
const holdsWritten = (stored: unknown, written: unknown) => {
  if (written === null || stored === null) return stored === written
  if (stored instanceof Date) return stored.getTime() === timestampMs(String(written))
  if (typeof stored === 'object') return isDeepStrictEqual(stored, JSON.parse(String(written)))
  return String(stored) === String(written)
}

/**
 * Runs the statements of the recorded action `runs` on `context`. Each time it reads the user, it checks that every
 * column it wrote earlier holds what it wrote, as Supabase Auth relies on reading back, for example, the one-time
 * code's hash and the time it sent it: a database that keeps another value fails the replay.
 */
export const replay = async (client: pg.Client, runs: [Run, Run], context: Context) => {
  const params = substituter(runs, context)
  const written = new Map<string, Map<string, unknown>>()
  for (const [index, statement] of runs[0].statements.entries()) {
    const values = params(index)
    const { rows } = await query(client, statement.sql, values)
    const update = usersUpdatePattern.exec(statement.sql)
    if (update) {
      const id = String(values[Number(update[2]) - 1])
      const columns = written.get(id) ?? new Map<string, unknown>()
      for (const [, column, position] of update[1]!.matchAll(assignmentPattern)) columns.set(column!, values[Number(position) - 1])
      written.set(id, columns)
    }
    if (!statement.sql.startsWith('SELECT users.')) continue
    for (const row of rows) {
      for (const [column, value] of written.get(row.id) ?? []) {
        if (!holdsWritten(row[column], value)) throw new Error(`Supabase Auth reads back ${column} of user ${row.id} other than it wrote`)
      }
    }
  }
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
