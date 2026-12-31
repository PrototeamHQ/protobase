import { fails } from './failing'
import type { Reading } from './reads'
import { SourceError } from './source-error'
import { block } from './source-state'
import { causeOf } from './stop-cause'
import type { ReadName, Synced } from './synced'

/** How asking a source went when it did not work: it asks to wait until then, or it failed. */
export type NotAnswered = { waitUntil: Date } | { failed: SourceError }

/** Runs `work`, which asks the source for a read; undefined when it answered. */
export const asking = async ({ db }: Reading, synced: Synced, read: ReadName, work: () => Promise<void>): Promise<NotAnswered | undefined> => {
  try {
    await work()
  } catch (error) {
    if (!(error instanceof SourceError)) throw error
    if (error.kind === 'wait') return { waitUntil: await block(db, synced.sync.source.name, error) }
    await fails(db, [synced], read, { message: error.message, cause: causeOf(error) })
    return { failed: error }
  }
  return undefined
}
