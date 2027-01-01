import type { ViewModel } from '@protobase/schema'
import type { Deps } from '../deps'
import { defineJob } from '../jobs/define-job'
import type { JobContext, JobDefinition } from '../jobs/job-types'
import { asking } from './asking'
import { holdSource } from './holding'
import { pollSchedule } from './poll-schedule'
import { pollSource } from './poll-source'
import { OwnCodeError } from './own-code'
import type { MatchUsers } from './people'
import { pushWaiting } from './push'
import { matchLate, readPage, type PageTaken, type Reading } from './reads'
import { looksUp } from './relations'
import { sourceClient, type SourceClient } from './source-client'
import { SourceError } from './source-error'
import { block, blockedUntil } from './source-state'
import { checkStamp } from './stamp'
import { noteStopped } from './stopped'
import { syncedOf, type Synced } from './synced'
import { tellAuthors } from './tell-authors'
import { tellStopped } from './tell-stopped'
import { pushJobName } from './track-sql'

/** The resources by their source, which they share: one declared twice would have two clocks and two rate limits. */
const bySource = (all: readonly Synced[], match: MatchUsers | undefined) =>
  [...new Set(all.map(({ sync }) => sync.source.name))].map((name) => {
    const resources = all.filter(({ sync }) => sync.source.name === name)
    const { source } = resources[0]!.sync
    if (resources.some(({ sync }) => sync.source !== source)) throw new Error(`Two sync sources are named "${name}": declare it once and share it between its resources`)
    if (source.users && !source.users.match && !match) throw new Error(`Sync source "${name}": its users need a match, as this app has no sign-in of its own to find them in`)
    return { source, resources, client: sourceClient(source) }
  })

/**
 * The resources' syncs: `sync.poll.<source>`, a recurring job per source that reads what changed and was deleted,
 * `sync.everything`, a job per page of everything, which a poll starts and goes on with after a process that died, and
 * `sync.push`, which sends the changes made here, started by each and by a poll. A source that does not answer fails
 * none: it counts as stopped until a poll works, which `admins` are told of. `match` finds the app's users by address, and
 * `views` have the labels of the fields.
 */
export const createSync = ({ deps, changes, views, origin, admins, match }: { deps: Deps; changes: string; views: readonly ViewModel[]; origin?: string; admins?: () => Promise<readonly string[]>; match?: MatchUsers }) => {
  const all = syncedOf(deps.registry)
  if (all.length === 0) return
  for (const synced of all) checkStamp(synced, origin)
  const telling = (send: JobContext['sendNotification']) => ({ ...(send && { send }), ...(origin !== undefined && { origin }), ...(deps.locale && { locale: deps.locale }) })
  const readingOf = ({ db, signal, sendNotification: send }: Pick<JobContext, 'db' | 'signal' | 'sendNotification'>, client: SourceClient): Reading => ({
    db: db.unscoped('a sync keeps every record'), registry: deps.registry, changes, client, signal, ...(match && { match }), ...(origin !== undefined && { origin }),
    tell: tellStopped({ ...telling(send), ...(admins && { admins }) }), tellAuthors: tellAuthors({ ...telling(send), views }),
  })
  const sources = bySource(all, match)

  const sourceOf = (resource: string) => sources.find(({ resources }) => resources.some(({ name }) => name === resource))

  const everything = defineJob<{ resource: string }>({
    name: 'sync.everything',
    concurrency: 2,
    timeout: '2 minutes',
    longQueries: true,
    maxAttempts: 1,
    run: async ({ resource }, context) => {
      const of = sourceOf(resource)
      if (!of) return
      const synced = of.resources.find(({ name }) => name === resource)!
      const reading = readingOf(context, of.client)
      const next = (runAt?: Date) => everything.enqueue(reading.db, { resource }, { key: resource, ...(runAt && { runAt }) })
      const blocked = await blockedUntil(reading.db, of.source.name)
      if (blocked) return void (await next(blocked))
      let taken: PageTaken | undefined
      const missed = await asking(reading, synced, 'everything', async () => void (taken = await readPage(reading, synced, 'everything')))
      if (taken === 'more') await next()
      if (missed && 'waitUntil' in missed) await next(missed.waitUntil)
      // Records that came before the ones they name find them now, not at the next poll, which may be a day away.
      if (taken === 'done') for (const one of all.filter((one) => one === synced || looksUp(one, resource))) await matchLate(reading, one)
      await noteStopped(reading, of.source, of.resources)
    },
  })

  const push = defineJob<{ resource: string }>({
    name: pushJobName,
    concurrency: 2,
    timeout: '5 minutes',
    maxAttempts: 1,
    run: async ({ resource }, context) => {
      const of = sourceOf(resource)
      const synced = of?.resources.find(({ name }) => name === resource)
      if (!of || !synced || synced.pushed.length === 0) return
      const reading = readingOf(context, of.client)
      const goOnAt = (await blockedUntil(reading.db, of.source.name)) ?? (await pushWaiting(reading, synced).catch(async (error: unknown) => {
        // What the app's own code failed on is set aside, so the next job sends the others, and this one fails with why.
        if (error instanceof OwnCodeError) {
          await push.enqueue(reading.db, { resource }, { key: resource })
          throw error.cause
        }
        if (!(error instanceof SourceError)) throw error
        if (error.kind === 'wait') return block(reading.db, of.source.name, error)
        return void (await holdSource(reading.db, of.source))
      }))
      // Beside the job a new change waits in, which has not to wait as long.
      if (goOnAt) await push.enqueue(reading.db, { resource }, { key: `${resource}:later`, mode: 'replace', runAt: goOnAt })
    },
  })

  const pollOf = ({ source, resources, client }: (typeof sources)[number]) => {
    const poll: JobDefinition = defineJob({
      name: `sync.poll.${source.name}`,
      schedule: pollSchedule(source.every, `Sync source "${source.name}" every`),
      timeout: '5 minutes',
      longQueries: true,
      maxAttempts: 1,
      run: async (_payload, context) => {
        const reading = readingOf(context, client)
        const goOnAt = await pollSource(reading, source, resources, {
          everything: ({ name }) => everything.enqueue(reading.db, { resource: name }, { key: name }),
          push: ({ name }) => push.enqueue(reading.db, { resource: name }, { key: name }),
        })
        if (goOnAt) await poll.enqueue(reading.db, undefined, { key: source.name, runAt: goOnAt })
        await noteStopped(reading, source, resources)
      },
    })
    return poll
  }

  return { jobs: [everything, ...(all.some(({ pushed }) => pushed.length > 0) ? [push] : []), ...sources.map(pollOf)] as JobDefinition[] }
}
