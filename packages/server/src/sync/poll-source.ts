import type { SyncSource } from '@protobase/schema'
import { asking } from './asking'
import { fails } from './failing'
import { matchLate, readPage, type Reading } from './reads'
import { release } from './holding'
import { dropUnsent, forgetConfirmed, hasWaiting } from './pending'
import { blockedUntil } from './source-state'
import { everythingDue, forgetReads, keepReads, prepareReads } from './start-reads'
import { causeOf } from './stop-cause'
import { noteStopped } from './stopped'
import { databaseNow, type ReadName, type Synced } from './synced'

/** Starts a job of a resource. */
type NextJob = (synced: Synced) => Promise<unknown>

/** How long one poll reads on, which a worker that shuts down waits for. */
const pollForMs = 20_000

/**
 * Reads what changed and was deleted of each resource of a source, and has everything read of those it is time to, and
 * the changes sent of those that have any waiting, once what changed there is known. Gives when to go on where it stopped, when there was more than one poll takes or the source asks to wait.
 */
export const pollSource = async (reading: Reading, source: SyncSource, resources: readonly Synced[], next: { everything: NextJob; push: NextJob }): Promise<Date | undefined> => {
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

  // Every list of the resource was read, so what the source has is known here.
  const inStep = async (synced: Synced, since: Date) => {
    if (synced.pushed.length === 0) return
    await release(db, synced, since)
    await forgetConfirmed(db, synced, since)
    if (await hasWaiting(db, synced)) await next.push(synced)
  }

  const poll = async (): Promise<Date | undefined> => {
    for (const synced of resources) {
      const since = await databaseNow(db)
      let failed = false
      for (const read of ['changed', ...(synced.sync.deleted ? ['deleted'] : [])] as ReadName[]) {
        const went = await readList(synced, read)
        if (typeof went === 'object') return went.goOnAt
        failed = went === 'failed'
        if (failed) break
      }
      if (!failed) await inStep(synced, since)
      // Goes on with everything after a process that died, and starts it again when it is time to.
      if (await everythingDue(db, synced)) await next.everything(synced)
    }
    return
  }

  for (const synced of resources) {
    await keepReads(db, synced)
    await forgetReads(db, synced)
    await dropUnsent(db, synced)
  }
  const goOnAt = (await blockedUntil(db, source.name)) ?? (await poll())
  for (const synced of resources) await matchLate(reading, synced)
  await noteStopped(reading, source, resources)
  return goOnAt
}
