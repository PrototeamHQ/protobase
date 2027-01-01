import type { Deps } from '../deps'
import { defineJob } from '../jobs/define-job'
import type { JobContext, JobDefinition } from '../jobs/job-types'
import { asking } from './asking'
import { pollSchedule } from './poll-schedule'
import { pollSource } from './poll-source'
import { matchLate, readPage, type PageTaken, type Reading } from './reads'
import { looksUp } from './relations'
import { sourceClient, type SourceClient } from './source-client'
import { blockedUntil } from './source-state'
import { noteStopped } from './stopped'
import { syncedOf, type Synced } from './synced'
import { tellStopped } from './tell-stopped'

/** The resources by their source, which they share: one declared twice would have two clocks and two rate limits. */
const bySource = (all: readonly Synced[]) =>
  [...new Set(all.map(({ sync }) => sync.source.name))].map((name) => {
    const resources = all.filter(({ sync }) => sync.source.name === name)
    const { source } = resources[0]!.sync
    if (resources.some(({ sync }) => sync.source !== source)) throw new Error(`Two sync sources are named "${name}": declare it once and share it between its resources`)
    return { source, resources, client: sourceClient(source) }
  })

/**
 * The resources' syncs: `sync.poll.<source>`, a recurring job per source that reads what changed and was deleted, and
 * `sync.everything`, a job per page of everything, which a poll starts and goes on with after a process that died. A
 * source that does not answer fails neither: it counts as stopped until a poll works, which `admins` are told of.
 */
export const createSync = ({ deps, changes, origin, admins }: { deps: Deps; changes: string; origin?: string; admins?: () => Promise<readonly string[]> }) => {
  const all = syncedOf(deps.registry)
  if (all.length === 0) return
  const readingOf = ({ db, signal, sendNotification: send }: Pick<JobContext, 'db' | 'signal' | 'sendNotification'>, client: SourceClient): Reading => ({
    db: db.unscoped('a sync keeps every record'), registry: deps.registry, changes, client, signal,
    tell: tellStopped({ ...(send && { send }), ...(admins && { admins }), ...(origin !== undefined && { origin }), ...(deps.locale && { locale: deps.locale }) }),
  })
  const sources = bySource(all)

  const everything = defineJob<{ resource: string }>({
    name: 'sync.everything',
    concurrency: 2,
    timeout: '2 minutes',
    longQueries: true,
    maxAttempts: 1,
    run: async ({ resource }, context) => {
      const of = sources.find(({ resources }) => resources.some(({ name }) => name === resource))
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

  const pollOf = ({ source, resources, client }: (typeof sources)[number]) => {
    const poll: JobDefinition = defineJob({
      name: `sync.poll.${source.name}`,
      schedule: pollSchedule(source.every, `Sync source "${source.name}" every`),
      timeout: '5 minutes',
      longQueries: true,
      maxAttempts: 1,
      run: async (_payload, context) => {
        const reading = readingOf(context, client)
        const goOnAt = await pollSource(reading, source, resources, ({ name }) => everything.enqueue(reading.db, { resource: name }, { key: name }))
        if (goOnAt) await poll.enqueue(reading.db, undefined, { key: source.name, runAt: goOnAt })
        await noteStopped(reading, source, resources)
      },
    })
    return poll
  }

  return { jobs: [everything, ...sources.map(pollOf)] as JobDefinition[] }
}
