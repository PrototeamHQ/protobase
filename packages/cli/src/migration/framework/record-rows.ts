import { modelHash } from '@protobase/server/internal/migrations'
import type { RecordRow } from '../record/record-block'
import { sameJson } from '../snapshot/same-json'
import type { Snapshot } from '../snapshot/snapshot-file'

// The row `migrate` inserts into the record for the framework's steps, in the transaction that applies them.

/** A row that records `model` under `id`, what the snapshot decided, and whether it is additive, with what runs once it commits. */
export const frameworkRow = (id: string, committed: Snapshot, model: Snapshot['model'], decisions: Snapshot['decisions'], additive: boolean, afterSql: string | undefined): RecordRow => ({
  id,
  number: null,
  name: `protobase ${committed.protobaseVersion}`,
  protobaseVersion: committed.protobaseVersion,
  // The snapshot's own model when it is the whole of it, which the server's startup compares as written.
  model: { model, modelHash: sameJson(model, committed.model) ? committed.modelHash : modelHash(model), physical: committed.physical },
  decisions,
  additive,
  completed: afterSql === undefined,
  ...(afterSql !== undefined && { afterSql }),
})
