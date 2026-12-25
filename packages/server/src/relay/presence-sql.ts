import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { quoteIdent, tableSql } from '../changes/capture-sql'
import type { PresenceModel } from './presence-model'
import type { PresenceChange } from './presence-report'

export type PresenceTable = { table: string; user: string; status: string; at: string }

export const presenceTableOf = (presence: PresenceModel): PresenceTable => ({
  table: tableSql(presence.model),
  user: presence.model.fields[presence.user]!.column,
  status: presence.model.fields[presence.status]!.column,
  at: presence.model.fields[presence.at]!.column,
})

const time = (milliseconds: number) => new Date(milliseconds).toISOString()
const column = (name: string) => sql.raw(quoteIdent(name))

/**
 * Writes each person's latest change in one statement, typed by the table's own row type: a record is created, or its
 * status and time replaced when the change began later than what it holds, so a report the relay sends again, or one
 * that arrives after a later one, changes nothing and raises no event.
 */
const upsert = (presence: PresenceTable, changes: readonly PresenceChange[], different = false) => {
  const [user, status, at] = [column(presence.user), column(presence.status), column(presence.at)]
  const rows = changes.map((change) => ({
    [presence.user]: change.user,
    [presence.status]: change.status,
    [presence.at]: time(change.at),
  }))
  const table = sql.raw(presence.table)
  return sql`insert into ${table} as kept (${user}, ${status}, ${at})
    select distinct on (change.${user}) change.${user}, change.${status}, change.${at}
    from jsonb_populate_recordset(null::${table}, ${JSON.stringify(rows)}::jsonb) as change
    order by change.${user}, change.${at} desc
    on conflict (${user}) do update set ${status} = excluded.${status}, ${at} = excluded.${at}
    where excluded.${at} > kept.${at}${different ? sql` and excluded.${status} is distinct from kept.${status}` : sql``}`
}

export const presenceUpsert = (presence: PresenceModel, changes: readonly PresenceChange[], different?: boolean) =>
  upsert(presenceTableOf(presence), changes, different)

/** After the relay restarted at `started`: everyone it has not reported since, and not offline yet, is offline as of then. */
const restart = (presence: PresenceTable, started: number) => {
  const [status, at] = [column(presence.status), column(presence.at)]
  return sql`update ${sql.raw(presence.table)} set ${status} = 'offline', ${at} = ${time(started)}
    where ${at} < ${time(started)} and ${status} <> 'offline'`
}

export const presenceRestart = (presence: PresenceModel, started: number) => restart(presenceTableOf(presence), started)

/**
 * Records a report: its changes, then, when the relay started at another time than this process last saw, the people
 * it lost. Each statement is safe to run again, so a report the relay retries after a failure finishes the work.
 */
export const presenceTableWriter = (db: Db, presence: PresenceTable) => {
  // Only the latest start, so the restart's update runs once in each process for each start of the relay.
  let seen: number | undefined
  return async ({ started, changes }: { started: number; changes: readonly PresenceChange[] }) => {
    if (changes.length > 0) await upsert(presence, changes).execute(db)
    if (seen === started) return
    await restart(presence, started).execute(db)
    seen = started
  }
}

export const presenceWriter = (db: Db, presence: PresenceModel) => presenceTableWriter(db, presenceTableOf(presence))
