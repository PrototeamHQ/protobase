import type { SyncSource } from '@protobase/schema'
import { asking } from './asking'
import { fails } from './failing'
import { matchLate, readPage, type Reading } from './reads'
import { blockedUntil } from './source-state'
import { everythingDue, forgetReads, keepReads, prepareReads } from './start-reads'
import { causeOf } from './stop-cause'
import { noteStopped } from './stopped'
import type { ReadName, Synced } from './synced'

/** How long one poll reads on, which a worker that shuts down waits for. */
const pollForMs = 20_000

/**
 * Reads what changed and was deleted of each resource of a source, and calls `readEverything` for those it is time to.
 * Gives when to go on where it stopped, when there was more than one poll takes or the source asks to wait.
 */
export const pollSource = async (reading: Reading, source: SyncSource, resources: readonly Synced[], readEverything: (synced: Synced) => Promise<unknown>): Promise<Date | undefined> => {
  const { db } = reading
  const until = Date.now() + pollForMs

  // One list to its end: whether it got there, the source `failed` it, or the poll has to stop.
  const readList = async (synced: Synced, read: ReadName): Promise<'done' | 'failed' | { stop: true; goOnAt?: Date }> => {
    let more = false
    const missed = await asking(reading, synced, read, async () => {
      if (read === 'changed') await prepareReads(reading, synced)
      do more = (await readPage(reading, synced, read)) === 'more'
      while (more && Date.now() < until)
    })
    if (!missed) return more ? { stop: true, goOnAt: new Date() } : 'done'
    if ('waitUntil' in missed) return { stop: true, goOnAt: missed.waitUntil }
    if (!missed.failed.unreachable) return 'failed'
    // One that gives no answer at all gives none for its other resources either, so those need not wait for one each.
    await fails(db, resources, 'changed', { message: missed.failed.message, cause: causeOf(missed.failed) })
    return { stop: true }
  }

  const poll = async (): Promise<Date | undefined> => {
    for (const synced of resources) {
      for (const read of ['changed', ...(synced.sync.deleted ? ['deleted'] : [])] as ReadName[]) {
        const went = await readList(synced, read)
        if (typeof went === 'object') return went.goOnAt
        if (went === 'failed') break
      }
      // Goes on with everything after a process that died, and starts it again when it is time to.
      if (await everythingDue(db, synced)) await readEverything(synced)
    }
    return
  }

  for (const synced of resources) {
    await keepReads(db, synced)
    await forgetReads(db, synced)
  }
  const goOnAt = (await blockedUntil(db, source.name)) ?? (await poll())
  for (const synced of resources) await matchLate(reading, synced)
  await noteStopped(reading, source, resources)
  return goOnAt
}
