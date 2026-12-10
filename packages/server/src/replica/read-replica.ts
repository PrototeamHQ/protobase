import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { ReplicaRow } from './replica-state'

/**
 * Whether the database is a replica in recovery, and how its WAL receiver and replay stand. Every function and view it
 * reads answers on a primary too, and any role may read them. It reads the received position before the replayed one,
 * which the materialized `received` guarantees, so WAL that arrives between the two reads cannot make a replica that
 * applied all it received seem behind: one that replayed up to or past that position applied all of it.
 */
export const readReplica = async (db: Db): Promise<ReplicaRow> => {
  const { rows } = await sql<ReplicaRow>`
    with received as materialized (select pg_last_wal_receive_lsn() as lsn)
    select pg_is_in_recovery() as "inRecovery",
      exists (select from pg_stat_wal_receiver) as "receiving",
      (select status from pg_stat_wal_receiver) as "receiverStatus",
      coalesce(pg_last_wal_replay_lsn() >= received.lsn, received.lsn is null and pg_last_wal_replay_lsn() is null) as "replayedAll",
      extract(epoch from pg_last_xact_replay_timestamp())::float8 as "replayedAt",
      extract(epoch from clock_timestamp() - pg_last_xact_replay_timestamp())::float8 as "replayAgeSeconds"
    from received`.execute(db)
  return rows[0]!
}
