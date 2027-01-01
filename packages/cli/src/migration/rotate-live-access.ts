import { randomUUID } from 'node:crypto'
import type { ISql } from 'postgres'
import { accessRevocation, liveAccessTable, liveTokenSeconds, revocationsTableExists } from '@protobase/server/internal/migrations'

/**
 * Gives the live tokens a new access id when the config code changed, in the caller's transaction under the lock of
 * `migrate`: while `relay.live_access` holds an id for another config (`config`, the SHA-256 of the config module; a
 * bundle built without one counts as changed), the id is revoked in `changes.revocations`, so the changes service ends
 * every token given under the rules before, and a new one recorded, which the server reads as it starts and seals into
 * each token. The revocation lasts twice as long as such a token can (`liveTokenSeconds`): a server still on the old
 * config while the new one starts keeps sealing the old id, and its tokens end too as long as it stops within that
 * first hour. The revocations already past are deleted.
 * Partitions attached to a members table since the last run take its triggers first, whatever the config. Once the
 * config declares no members, this last rotation drops the function that names their holders.
 * Without the table, as for an app the relay does not serve, nothing is done; without a row, the first id is recorded.
 */
export const rotateLiveAccess = async (sql: ISql, config: string | undefined, out: (text: string) => void) => {
  const [table] = await sql.unsafe<{ found: boolean }[]>(`select to_regclass('${liveAccessTable}') is not null as found`)
  if (!table!.found) return
  const [partitions] = await sql.unsafe<{ found: boolean }[]>(`select to_regprocedure('relay.cover_live_member_partitions()') is not null as found`)
  if (partitions!.found) await sql.unsafe('select relay.cover_live_member_partitions()')
  const [row] = await sql.unsafe<{ id: string; config: string }[]>(`select id, config from ${liveAccessTable} for update`)
  if (row && config !== undefined && row.config === config) return
  if (row) {
    const [revocations] = await sql.unsafe<{ found: boolean }[]>(`select ${revocationsTableExists} as found`)
    if (revocations!.found) {
      await sql.unsafe(`delete from changes.revocations where exp <= extract(epoch from clock_timestamp())`)
      await sql.unsafe(`insert into changes.revocations (sid, exp) values ($1, ceil(extract(epoch from clock_timestamp()))::bigint + ${2 * liveTokenSeconds})`, [accessRevocation(row.id)])
      const [members] = await sql.unsafe<{ found: boolean }[]>(`select to_regprocedure('relay.live_member_grants()') is not null as found`)
      if (members!.found) {
        await sql.unsafe(`insert into changes.revocations (sid, exp)
          select $1 || ':' || grant_id, ceil(extract(epoch from clock_timestamp()))::bigint + ${2 * liveTokenSeconds}
          from relay.live_member_grants() grant_id`, [accessRevocation(row.id)])
      }
      out('ended the live tokens given under the config before\n')
    }
  }
  await sql.unsafe(`insert into ${liveAccessTable} (id, config) values ($1, $2) on conflict (one) do update set id = excluded.id, config = excluded.config`, [randomUUID(), config ?? ''])
  const [declared] = await sql.unsafe<{ found: boolean }[]>(`select to_regprocedure('relay.live_members_changed()') is not null as found`)
  if (!declared!.found) await sql.unsafe('drop function if exists relay.live_member_grants()')
}
