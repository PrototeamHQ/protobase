import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { appPresenceTable } from './app-people-sql'
import { presenceEvent } from './presence-commands'
import type { PresenceModel, PresenceStatus } from './presence-model'
import { presenceTableOf, presenceTableWriter, presenceUpsert } from './presence-sql'
import type { RelayCommand } from './relay-commands'

const relayPresence = { table: appPresenceTable, user: 'user_id', status: 'status', at: 'at' }
const raw = sql.raw(appPresenceTable)

/** Keeps relay reports for a later grant while publishing statuses of the current audience alone. */
export const appPresenceWriter = (db: Db) => presenceTableWriter(db, relayPresence)

/** Show an already-connected newcomer and clear published presence when someone no longer belongs. */
export const reconcilePresence = async (tx: Db, model: PresenceModel, members: { added: readonly string[]; removed: readonly string[]; channel: string }, id: string) => {
  const { added, removed, channel } = members
  if (added.length !== 0) {
    const { rows } = await sql<{ user: string; status: PresenceStatus }>`select user_id as "user", status from ${raw}
      where user_id = any(${added}) and status <> 'offline'`.execute(tx)
    if (rows.length !== 0) await presenceUpsert(model, rows.map((row) => ({ ...row, at: Date.now() })), true).execute(tx)
  }
  if (removed.length === 0) return []

  const target = presenceTableOf(model)
  const [user, status, at] = [sql.id(target.user), sql.id(target.status), sql.id(target.at)]
  const { rows } = await sql<{ user: string; at: Date }>`update ${sql.raw(target.table)} set ${status} = 'offline',
    ${at} = greatest(clock_timestamp(), ${at} + interval '1 millisecond')
    where ${user} = any(${removed}) and ${status} <> 'offline' returning ${user}::text as "user", ${at} as at`.execute(tx)
  return rows.map(({ user, at }): RelayCommand => ({ kind: 'publish', id: `${id}:offline:${user}`, channel, event: presenceEvent, payload: { user, status: 'offline', at: at.toISOString() } }))
}
