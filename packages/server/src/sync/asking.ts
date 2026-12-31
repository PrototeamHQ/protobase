import { fails } from './failing'
import type { Reading } from './reads'
import { SourceError } from './source-error'
import { block } from './source-state'
import type { ReadName, Synced } from './synced'

/** How asking a source went when it did not work: it asks to wait until then, or it failed, which `news` says when it worked until now. */
export type NotAnswered = { waitUntil: Date } | { failed: SourceError; news?: string }

export const outOfStep = ({ name, sync }: Synced, why: string) => `Resource "${name}" is out of step with "${sync.source.name}": ${why}`

/** Runs `work`, which asks the source for a read; undefined when it answered. */
export const asking = async ({ db }: Reading, synced: Synced, read: ReadName, work: () => Promise<void>): Promise<NotAnswered | undefined> => {
  try {
    await work()
  } catch (error) {
    if (!(error instanceof SourceError)) throw error
    if (error.kind === 'wait') return { waitUntil: await block(db, synced.sync.source.name, error) }
    const first = await fails(db, synced, read, error.message)
    return { failed: error, ...(first && { news: outOfStep(synced, error.message) }) }
  }
  return undefined
}
