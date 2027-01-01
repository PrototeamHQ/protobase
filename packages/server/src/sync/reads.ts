import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { SyncAsk, SyncPosition, SyncRow } from '@protobase/schema'
import type { Registry } from '../registry'
import { actAs } from './acting'
import { fails, works } from './failing'
import { valueAt } from './map-row'
import { nextPlace, type Place } from './next-place'
import { overlapMs } from './overlap'
import { matchWaiting } from './relations'
import type { SourceClient } from './source-client'
import { SourceError } from './source-error'
import { answered } from './source-state'
import { lockSynced, type ReadName, type Synced } from './synced'
import { takeChanged, takeDeletes, takeNew, takeUnseen } from './take-rows'

/** What a read needs of the app and of its job. `changes` is the schema of the change capture. */
export type Reading = { db: Db; registry: Registry; changes: string; client: SourceClient; signal: AbortSignal }

type Read = Place & { rechecking: boolean; since: Date | null; started_at: Date | null; done_at: Date | null }

/** How a page went: `more` follows, the read is `done`, or another process took this page meanwhile. `problem` is a new one of what was read. */
export type PageTaken = { state: 'more' | 'done' | 'overtaken'; problem?: string }

const readOf = async (db: Db, { name }: Synced, read: ReadName) =>
  (await sql<Read>`select "since", "cursor", "last", "skip", "repeats", "rechecking", "started_at", "done_at" from "sync"."reads" where "resource" = ${name} and "read" = ${read}`.execute(db)).rows[0]

const sameRead = (a: Read | undefined, b: Read) => JSON.stringify(a) === JSON.stringify(b)

const asked: Record<ReadName, (synced: Synced, at: SyncPosition) => SyncAsk> = {
  everything: ({ sync }, at) => sync.everything(at),
  changed: ({ sync }, at) => sync.changed(at),
  deleted: ({ sync }, at) => sync.deleted!(at),
}

const positionOf = (synced: Synced, { since, skip, cursor, last }: Read): SyncPosition =>
  ({ since: new Date(Math.max(0, since!.getTime() - overlapMs(synced))), skip, ...(cursor !== null && { cursor }), ...(last && { last }) })

const rowsIn = ({ sync }: Synced, body: unknown): SyncRow[] => {
  const rows = valueAt(body, sync.rows)
  if (!Array.isArray(rows)) throw new SourceError('refused', `The answer of ${sync.path} has no list at "${sync.rows}"`)
  return rows
}

const take = (trx: Db, synced: Synced, registry: Registry, read: ReadName, rows: readonly SyncRow[]) => {
  if (read === 'everything') return takeNew(trx, synced, registry, rows)
  if (read === 'changed') return takeChanged(trx, synced, registry, rows)
  return takeDeletes(trx, synced, rows)
}

/**
 * Reads one page and takes it, its place saved in the same transaction, so a process that dies continues at the page it
 * had.
 */
export const readPage = async ({ db, registry, changes, client, signal }: Reading, synced: Synced, read: ReadName): Promise<PageTaken> => {
  const { name, sync } = synced
  const at = (await readOf(db, synced, read))!
  // A job that was queued while another took the last page finds everything read.
  if (read === 'everything' && at.done_at !== null) return { state: 'done' }
  const answer = await client.read(sync.path, asked[read](synced, positionOf(synced, at)), signal)
  const rows = rowsIn(synced, answer.body)
  const { more, place } = nextPlace(sync, at, answer.body, rows)
  const started = at.started_at ?? answer.at
  const here = sql`"resource" = ${name} and "read" = ${read}`
  return db.transaction().execute(async (trx) => {
    await lockSynced(trx, synced)
    if (!sameRead(await readOf(trx, synced, read), at)) return { state: 'overtaken' }
    await actAs(trx, synced, changes)
    await take(trx, synced, registry, read, rows)
    await answered(trx, sync.source.name)
    // Whether a recheck works shows at its end, so a page of one does not clear what the last one ended with.
    if (!at.rechecking) await works(trx, synced, read)
    if (more) {
      await sql`update "sync"."reads" set "cursor" = ${place.cursor}, "last" = ${JSON.stringify(place.last)}::jsonb, "skip" = ${place.skip}, "repeats" = ${place.repeats}, "started_at" = ${started} where ${here}`.execute(trx)
      return { state: 'more' }
    }
    // The next poll starts at the source's clock as this one began, not at its newest row, or a quiet source would be read over and over.
    await sql`update "sync"."reads" set "since" = ${started}, "cursor" = null, "last" = null, "skip" = 0, "repeats" = 0, "rechecking" = false, "started_at" = null, "done_at" = now() where ${here}`.execute(trx)
    // The first read only adds: what it does not list was here before the sync.
    if (!at.rechecking) return { state: 'done' }
    const problem = await takeUnseen(trx, synced)
    if (problem === undefined) {
      await works(trx, synced, read)
      return { state: 'done' }
    }
    const first = await fails(trx, synced, read, problem)
    return { state: 'done', ...(first && { problem }) }
  })
}

/** Fills the relations that waited for a record that has come since. */
export const matchLate = async ({ db, registry, changes }: Reading, synced: Synced) =>
  db.transaction().execute(async (trx) => {
    await lockSynced(trx, synced)
    await actAs(trx, synced, changes)
    await matchWaiting(trx, synced, registry)
  })
