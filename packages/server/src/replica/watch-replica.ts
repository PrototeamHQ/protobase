import type { Db } from '@protobase/query'
import { readReplica } from './read-replica'
import { replicaState, type ReplicaRow, type ReplicaState } from './replica-state'

/** How often a server on a read replica reads its replication again. */
export const replicaReadIntervalMs = 15_000

export type ReplicaWatch = {
  /** The replication as last read, `undefined` on a primary. */
  state: () => ReplicaState | undefined
  /** Ends the reads and waits for one under way. */
  stop: () => Promise<void>
}

/**
 * Reads once whether the database is a read replica. A primary stays one while the process runs, so on a primary
 * that is all. On a replica it reads the replication again every `intervalMs`, never two reads at once, until `stop`;
 * a failed read goes to `report` and keeps the last state. The first read's error throws.
 */
export const watchReplica = async (db: Db, report: (error: unknown) => void, { read = readReplica, intervalMs = replicaReadIntervalMs }: { read?: (db: Db) => Promise<ReplicaRow>; intervalMs?: number } = {}): Promise<ReplicaWatch> => {
  let state = replicaState(await read(db))
  if (!state) return { state: () => undefined, stop: async () => {} }

  let reading: Promise<void> | undefined
  const timer = setInterval(() => {
    if (reading) return
    reading = read(db)
      .then((row) => {
        state = replicaState(row)
      }, report)
      .finally(() => {
        reading = undefined
      })
  }, intervalMs)
  timer.unref?.()
  return {
    state: () => state,
    stop: async () => {
      clearInterval(timer)
      await reading
    },
  }
}
