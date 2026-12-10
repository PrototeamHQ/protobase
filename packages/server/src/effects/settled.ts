import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { KeyValue } from '@protobase/schema'
import { decodeKey } from '@protobase/schema/internal'
import { quoteIdent } from '../changes/capture-sql'
import type { Entry } from '../registry'
import { effectsSchema } from './effects-sql'

/** How long `settled` waits, unless told otherwise. */
const defaultTimeoutMs = 30_000

/** The longest pause between two looks, which start at 20 ms and double. */
const maxPauseMs = 500

type Settles = { entry: Entry; effects: readonly string[]; changes: string }

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// Whether a row of the outbox is the record's: its key columns, as text, in the row after the change or before it.
const outboxMatch = (entry: Entry, key: string) => {
  const decoded = decodeKey(key, entry.keyTypes)
  const parts = (Array.isArray(decoded) ? decoded : [decoded]) as KeyValue[]
  const columns = entry.model.primaryKey.map((name) => entry.model.fields[name]!.column)
  const side = (row: string) => sql.join(columns.map((column, index) => sql`o.${sql.raw(row)} ->> ${column} = ${String(parts[index])}`), sql` and `)
  return sql`((${side('"new"')}) or (${side('"old"')}))`
}

type State = { waiting: boolean; error: string | null; dead: string | null }

/**
 * Waits until the effects of the record of `key` have acted on its changes: none is left in the outbox for the
 * dispatch, nor pending for its effects, so a change made while it waits makes it wait for that one too. It awaits the
 * runs of the app's workers and runs nothing itself, so a process without workers waits for those of another. Throws
 * when the record is left with a dead letter, made before the wait or during it, as a later change the effect brings in
 * step deletes it; and when `timeoutMs` passes first, with the last error of a change that failed.
 */
export const settle = async ({ entry, effects, changes }: Settles, db: Db, key: string, timeoutMs = defaultTimeoutMs) => {
  const deadline = Date.now() + timeoutMs
  const label = `The effects of ${entry.name} ${key}`
  for (let wait = 20; ; wait = Math.min(wait * 2, maxPauseMs)) {
    const { rows } = await sql<State>`select
        exists (select 1 from ${sql.raw(`${quoteIdent(changes)}."outbox"`)} o where o."resource" = ${entry.name} and ${outboxMatch(entry, key)})
          or exists (select 1 from ${sql.raw(`"${effectsSchema}"."pending"`)} where "effect" = any(${effects}::text[]) and "key" = ${key}) as waiting,
        (select "error" from ${sql.raw(`"${effectsSchema}"."pending"`)} where "effect" = any(${effects}::text[]) and "key" = ${key} and "error" is not null limit 1) as error,
        (select "effect" || ': ' || coalesce("error", '') from ${sql.raw(`"${effectsSchema}"."dead"`)} where "effect" = any(${effects}::text[]) and "key" = ${key} limit 1) as dead`.execute(db)
    const state = rows[0]!
    if (!state.waiting && state.dead !== null) throw new Error(`${label} failed for good: ${state.dead}`)
    if (!state.waiting) return
    if (Date.now() + wait > deadline) throw new Error(`${label} did not settle within ${timeoutMs} ms${state.error ? `: ${state.error}` : ''}`)
    await pause(wait)
  }
}
