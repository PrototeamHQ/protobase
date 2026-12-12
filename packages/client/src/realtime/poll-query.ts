import { NetworkError } from '../network-error'
import type { ChangeTable } from './change-payload'
import type { RealtimeChangePayload } from './realtime-types'
import { ReadRefused } from './supabase-rest'

/** How often a table that gives no live token is read again. */
export const pollMs = 30_000

/**
 * The most rows a poll reads of a table; a filter that keeps more fails its listener rather than reading them all. One
 * less than the most a read returns, so the read of one more row tells a filter that keeps more.
 */
export const pollRows = 999

export type PollQueryOptions = {
  table: ChangeTable
  /** The table's key's columns, which tell its rows apart. */
  key: readonly string[]
  /** At most `limit` rows the listener's filter keeps, as the reader may read them. */
  read: (limit: number) => Promise<Record<string, unknown>[]>
  now: () => Date
  /** The changes since the last read, as realtime-js payloads. */
  onChanges: (changes: RealtimeChangePayload[]) => void
  /** The first read is done, or a read is done again after one failed: what changes from here on is heard. */
  onReady: () => void
  onFailed: (reason: string) => void
  everyMs?: number
  limit?: number
}

const readFailure = (error: unknown) => {
  if (error instanceof ReadRefused || error instanceof NetworkError) return { failed: error.message }
  throw error
}

/**
 * A table followed by reading the rows a listener keeps again every `everyMs`, in place of a live query, and telling
 * the rows that came, changed and went since the last read: an INSERT, an UPDATE with the row before as `old`, and a
 * DELETE with the row that went as `old`, by its key. The first read only sets what is there. A read that fails is
 * tried again at the next; a filter that keeps more than `limit` rows fails the listener and reads no more.
 */
export const pollQuery = ({ table, key, read, now, onChanges, onReady, onFailed, everyMs = pollMs, limit = pollRows }: PollQueryOptions) => {
  let known: Map<string, Record<string, unknown>> | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  let failing = false
  const keyOf = (row: Record<string, unknown>) => JSON.stringify(key.map((column) => row[column]))
  const payload = (eventType: RealtimeChangePayload['eventType'], after: Record<string, unknown>, before: Record<string, unknown>, at: string): RealtimeChangePayload => ({
    schema: table.schema,
    table: table.name,
    commit_timestamp: at,
    eventType,
    new: after,
    old: before,
    errors: null,
  })

  const diff = (previous: Map<string, Record<string, unknown>>, next: Map<string, Record<string, unknown>>) => {
    const at = now().toISOString()
    const changes: RealtimeChangePayload[] = []
    for (const [id, row] of next) {
      const before = previous.get(id)
      if (!before) changes.push(payload('INSERT', row, {}, at))
      else if (JSON.stringify(before) !== JSON.stringify(row)) changes.push(payload('UPDATE', row, before, at))
    }
    for (const [id, row] of previous) if (!next.has(id)) changes.push(payload('DELETE', {}, row, at))
    return changes
  }

  const tick = async () => {
    const rows = await read(limit + 1).catch(readFailure)
    if (stopped) return
    if (!Array.isArray(rows)) {
      failing = true
      onFailed(rows.failed)
    } else if (rows.length > limit) return onFailed(`${table.name} is read again in place of live changes, at most ${limit} rows, and this filter keeps more`)
    else {
      const next = new Map(rows.map((row) => [keyOf(row), row]))
      const previous = known
      known = next
      if (previous) {
        const changes = diff(previous, next)
        if (changes.length > 0) onChanges(changes)
      }
      if (!previous || failing) onReady()
      failing = false
    }
    timer = setTimeout(() => void tick(), everyMs)
  }

  void tick()
  return {
    stop: () => {
      stopped = true
      clearTimeout(timer)
    },
  }
}
