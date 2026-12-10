import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { ReplicaRow } from './replica-state'

/**
 * Whether the database is a replica in recovery, and how its WAL receiver and replay stand. Every function and view it
 * reads answers on a primary too, and any role may read them.
 */
export const readReplica = async (db: Db): Promise<ReplicaRow> => {
  const { rows } = await sql<ReplicaRow>`
    select pg_is_in_recovery() as "inRecovery",
      exists (select from pg_stat_wal_receiver) as "receiving",
      (select status from pg_stat_wal_receiver) as "receiverStatus",
      pg_last_wal_receive_lsn() is not distinct from pg_last_wal_replay_lsn() as "replayedAll",
      extract(epoch from pg_last_xact_replay_timestamp())::float8 as "replayedAt",
      extract(epoch from clock_timestamp() - pg_last_xact_replay_timestamp())::float8 as "replayAgeSeconds"`.execute(db)
  return rows[0]!
}
