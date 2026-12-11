import { encodeKey } from '@protobase/schema/internal'
import { liveTokenKey } from '../live/token/live-key'
import { changeResource } from '../live/token/live-tokens'
import { sealPullToken } from '../live/token/pull-token'
import type { Entry } from '../registry'
import type { Notice, NoticeFeed } from './notice-feed'

export type ChangesFeedOptions = {
  /** The changes service, protobase-changes, as the app's server reaches it (`realtime.relay.changesUrl`). */
  url: string
  /** The app's id there, as on the relay, which is also its tokens' issuer. */
  app: string
  /** The relay's ticket key, from which the pull token's key is derived as a live token's is. */
  ticketKey: string
  /** The live resources whose changes the feed hears of, each by the table it reads. */
  entries: readonly Entry[]
  /** Where a failed pull goes; the next one tries again. */
  report: (error: unknown) => void
  /** The first wait after a failed pull, doubling up to `maxRetryMs`. */
  retryMs?: number
  maxRetryMs?: number
  fetch?: typeof fetch
}

/** One change as a `thin` payload carries it: its table, operation and key columns as text. */
export type PulledChange = { resource: string; operation: 'insert' | 'update' | 'delete' | 'truncate'; key?: Record<string, string> }

/** A CloudEvent of a pull: a transaction with its changes, or a position past what was skipped, each with its cursor. */
export type PulledEvent = { type: string; time?: string; cursor: string; data?: { changes: PulledChange[] } }

const operations = { insert: 'create', update: 'update', delete: 'delete' } as const

// The record key of `entry` in a change's key columns; undefined when the change lacks one of them.
const keyOf = (entry: Entry, key: Record<string, string> | undefined) => {
  const values = entry.model.primaryKey.map((name) => key?.[entry.model.fields[name]!.column])
  return values.every((value) => value !== undefined) ? encodeKey(values as string[]) : undefined
}

/** The entries by the table each reads, as the change stream names it; one whose name it never takes is left out. */
export const entriesByTable = (entries: readonly Entry[]) => {
  const byTable = new Map<string, Entry[]>()
  for (const entry of entries) {
    const table = changeResource(entry.model)
    if (table !== undefined) byTable.set(table, [...(byTable.get(table) ?? []), entry])
  }
  return byTable
}

/**
 * The notices of a pull's events: each insert, update and delete of a table of `entries`, once for each entry on it.
 * A truncate names no record, so it is passed over, as Supabase Realtime sends none.
 */
export const pulledNotices = (events: readonly PulledEvent[], byTable: ReadonlyMap<string, readonly Entry[]>): Notice[] =>
  events.flatMap((event) =>
    (event.data?.changes ?? []).flatMap((change) => {
      if (change.operation === 'truncate') return []
      const operation = operations[change.operation]
      return (byTable.get(change.resource) ?? []).flatMap((entry) => {
        const key = keyOf(entry, change.key)
        return key === undefined ? [] : [{ resource: entry.name, key, operation, at: event.time! }]
      })
    }),
  )

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true })
  })

/**
 * The keys of the live resources' changes, pulled from the app's changes service while at least one listener listens,
 * however many do: one long poll at a time, `GET <url>/apps/<app>/changes`, which answers as soon as a transaction
 * commits, each from the cursor of the last event, the first from now. A cursor the service no longer holds starts
 * again from now and reports what was missed; a failed pull is reported and tried again after a wait.
 */
export const changesFeed = ({ url, app, ticketKey, entries, report, retryMs = 1000, maxRetryMs = 30_000, fetch: fetchImpl = fetch }: ChangesFeedOptions): NoticeFeed => {
  const byTable = entriesByTable(entries)
  const resources = [...byTable.keys()]
  const address = `${url.replace(/\/$/, '')}/apps/${encodeURIComponent(app)}/changes`
  const key = liveTokenKey(ticketKey)
  const listeners = new Set<(notices: Notice[]) => void>()
  let running: AbortController | undefined

  // One long poll's events, or `undefined` when the cursor no longer resumes.
  const pull = async (cursor: string | undefined, signal: AbortSignal) => {
    const token = await sealPullToken(await key, app, resources)
    const response = await fetchImpl(cursor === undefined ? address : `${address}?cursor=${encodeURIComponent(cursor)}`, { headers: { authorization: `Bearer ${token}` }, signal })
    if (response.status === 410) return
    if (!response.ok) throw new Error(`The changes service at ${url} answered ${response.status} to the pull of the changes /api/sb/realtime/v1 sends`)
    return (await response.json()) as PulledEvent[]
  }

  const follow = async (signal: AbortSignal) => {
    let cursor: string | undefined
    let wait = retryMs
    while (!signal.aborted) {
      const pulled = await pull(cursor, signal).then(
        (events) => ({ events }),
        (error: unknown) => ({ error }),
      )
      if (signal.aborted) return
      if ('error' in pulled) {
        report(pulled.error)
        await pause(wait, signal)
        wait = Math.min(wait * 2, maxRetryMs)
        continue
      }
      wait = retryMs
      if (pulled.events === undefined) {
        if (cursor !== undefined) report(new Error(`The changes service at ${url} no longer holds the changes after the last one /api/sb/realtime/v1 heard of: those in between were not sent`))
        cursor = undefined
        continue
      }
      cursor = pulled.events.at(-1)?.cursor ?? cursor
      const notices = pulledNotices(pulled.events, byTable)
      if (notices.length > 0) for (const listener of listeners) listener(notices)
    }
  }

  return {
    subscribe: (listener) => {
      listeners.add(listener)
      if (!running && resources.length > 0) {
        running = new AbortController()
        void follow(running.signal)
      }
      return {
        stop: () => {
          listeners.delete(listener)
          if (listeners.size > 0 || !running) return
          running.abort()
          running = undefined
        },
      }
    },
  }
}
