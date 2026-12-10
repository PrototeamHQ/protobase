/**
 * How the replication of a read replica stands: `streaming` while it receives the primary's changes and keeps up,
 * `behind` while it receives them but the newest one it applied is more than `farBehindSeconds` old, `disconnected`
 * while it receives none. `replayedAt`, when known, is when the newest change it applied was made on the primary.
 */
export type ReplicaState = { replication: 'streaming' } | { replication: 'behind' | 'disconnected'; replayedAt?: string }

/** What Postgres says of its recovery and its WAL receiver (see `readReplica`). */
export type ReplicaRow = {
  inRecovery: boolean
  /** Whether a WAL receiver runs, connected or connecting to the primary. */
  receiving: boolean
  /** The receiver's status, `null` for a role that may not read it (one without `pg_read_all_stats`). */
  receiverStatus: string | null
  /** Whether the replica applied all it received. */
  replayedAll: boolean
  /** When the newest transaction it applied was made on the primary, in seconds since the epoch, `null` before it applied any. */
  replayedAt: number | null
  /** How long ago that was, by the database's clock. */
  replayAgeSeconds: number | null
}

/** A replica whose newest applied change is older than this, while it has more to apply, is far behind: 5 minutes. */
export const farBehindSeconds = 300

/** The replication of the database the row describes, `undefined` for a primary. */
export const replicaState = (row: ReplicaRow): ReplicaState | undefined => {
  if (!row.inRecovery) return
  const replayedAt = row.replayedAt === null ? {} : { replayedAt: new Date(row.replayedAt * 1000).toISOString() }
  // A receiver that is starting, waiting or stopping gets no changes; a role that may not read its status sees only that it runs
  if (!row.receiving || (row.receiverStatus !== null && row.receiverStatus !== 'streaming')) return { replication: 'disconnected', ...replayedAt }
  // A replica that applied all it received is current, however old its newest change, as on a primary nobody writes to
  if (row.replayedAll || row.replayAgeSeconds === null || row.replayAgeSeconds <= farBehindSeconds) return { replication: 'streaming' }
  return { replication: 'behind', ...replayedAt }
}
