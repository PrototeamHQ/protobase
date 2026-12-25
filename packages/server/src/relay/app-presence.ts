import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { tableSql } from '../changes/capture-sql'
import { presenceEvent } from './presence-commands'
import type { PresenceModel } from './presence-model'
import type { RelayCommand } from './relay-commands'

/** Mark departing members offline and tell the people who could see them. */
export const clearPeoplePresence = async (tx: Db, presence: PresenceModel, { removed, channel }: { removed: readonly string[]; channel: string }, id: string) => {
  if (removed.length === 0) return []
  const { model } = presence
  const [user, status, at] = [presence.user, presence.status, presence.at].map((field) => sql.id(model.fields[field]!.column))
  const { rows } = await sql<{ user: string; at: Date }>`update ${sql.raw(tableSql(model))} set ${status} = 'offline',
    ${at} = greatest(clock_timestamp(), ${at} + interval '1 millisecond')
    where ${user} = any(${removed}) and ${status} <> 'offline' returning ${user}::text as "user", ${at} as at`.execute(tx)
  return rows.map(({ user, at }): RelayCommand => ({ kind: 'publish', id: `${id}:offline:${user}`, channel, event: presenceEvent, payload: { user, status: 'offline', at: at.toISOString() } }))
}
