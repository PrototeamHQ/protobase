import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { tableSql } from '../changes/capture-sql'
import { presenceEvent } from './presence-commands'
import type { PresenceModel } from './presence-model'
import type { RelayCommand } from './relay-commands'

export type ObservedPresence = { user: string; at: string }

const presenceColumns = ({ model, user, status, at }: PresenceModel) =>
  [user, status, at].map((field) => model.fields[field]!.column) as [string, string, string]

/** Read the presence a departure may clear before checking who still has access. */
export const observePeoplePresence = async (db: Db, presence: PresenceModel, ids: readonly string[]) => {
  if (ids.length === 0) return []
  const [user, status, at] = presenceColumns(presence).map((field) => sql.id(field))
  const { rows } = await sql<ObservedPresence>`select ${user}::text as "user", ${at}::text as at
    from ${sql.raw(tableSql(presence.model))} where ${user} = any(${ids}) and ${status} <> 'offline'`.execute(db)
  return rows
}

/** Mark departing members offline only if their observed report is still current. */
export const clearPeoplePresence = async (tx: Db, presence: PresenceModel, move: { removed: readonly string[]; channel: string; observed: readonly ObservedPresence[] }, id: string) => {
  const [userColumn, statusColumn, timeColumn] = presenceColumns(presence)
  const removed = new Set(move.removed)
  const before = move.observed.filter(({ user }) => removed.has(user)).map(({ user, at }) => ({ [userColumn]: user, [timeColumn]: at }))
  if (before.length === 0) return []
  const [user, status, at] = [userColumn, statusColumn, timeColumn].map((field) => sql.id(field))
  const table = sql.raw(tableSql(presence.model))
  const { rows } = await sql<ObservedPresence>`update ${table} as kept set ${status} = 'offline',
    ${at} = kept.${at} + interval '1 microsecond'
    from jsonb_populate_recordset(null::${table}, ${JSON.stringify(before)}::jsonb) as observed
    where kept.${user} = observed.${user} and kept.${at} = observed.${at} and kept.${status} <> 'offline'
    returning kept.${user}::text as "user", to_char(kept.${at}::timestamptz at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at`.execute(tx)
  const { channel } = move
  return rows.map(({ user, at }): RelayCommand => ({ kind: 'publish', id: `${id}:offline:${user}`, channel, event: presenceEvent, payload: { user, status: 'offline', at } }))
}
