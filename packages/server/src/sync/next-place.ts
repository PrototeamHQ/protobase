import type { SyncRow, SyncSpec } from '@protobase/schema'
import { idText, valueAt } from './map-row'
import { SourceError } from './source-error'

/** Where a read is in its list: what the page before ended with, how many rows came before, and how many pages in a row ended with that same row. */
export type Place = { cursor: string | null; last: SyncRow | null; skip: number; repeats: number }

/** The least rows a read by number goes back when its pages moved. */
const stepBack = 100

/**
 * The most pages in a row of a read by number that may end with the same row, as they do when as many rows as a page goes
 * on came in before it. Past it the source ignores the number, and would give the same page for ever.
 */
const mostRepeats = 5

type Lists = Pick<SyncSpec, 'path' | 'key' | 'cursor' | 'more' | 'bySkip'>

// The cursor of the next page as text, as it is kept; null where the answer has none, which some sources say with an empty one.
const cursorIn = (path: string, body: unknown, at: string) => {
  const given = valueAt(body, at)
  if (given === undefined || given === null || given === '') return null
  const cursor = idText(given)
  if (cursor === undefined) throw new SourceError('refused', `The answer of ${path} has a cursor at "${at}" that is neither text nor a number`)
  return cursor
}

/** Where a list goes on after a page: `more` whether anything follows, and the place its next page starts at. */
export const nextPlace = ({ path, key, cursor: cursorAt, more: moreAt, bySkip = false }: Lists, at: Place, body: unknown, rows: readonly SyncRow[]): { more: boolean; place: Place } => {
  const idOf = (row: SyncRow) => String(valueAt(row, key.from))
  // Pages by number moved when this one lacks the row it was to start at: some rows were passed over, so it goes back.
  if (bySkip && at.last !== null && at.skip > 0 && !rows.some((row) => idOf(row) === idOf(at.last!))) {
    return { more: true, place: { cursor: null, last: at.last, skip: Math.max(0, at.skip - Math.max(rows.length, stepBack)), repeats: 0 } }
  }
  const cursor = cursorAt === undefined ? null : cursorIn(path, body, cursorAt)
  const last = rows.at(-1) ?? null
  const repeats = at.last !== null && last !== null && idOf(at.last) === idOf(last) && at.cursor === cursor ? at.repeats + 1 : 0
  const place = { cursor, last, skip: bySkip ? Math.max(0, at.skip + rows.length - 1) : 0, repeats }
  // Only an empty page ends a list that does not say so, as a source may give fewer rows than it was asked for. A page
  // by number starts at the row the one before ended with, so there one row alone is the end.
  const any = rows.length > (bySkip ? 1 : 0)
  const says = moreAt === undefined ? cursorAt === undefined || cursor !== null : valueAt(body, moreAt) === true
  const more = any && says
  if (more && repeats > (bySkip ? mostRepeats : 0)) throw new SourceError('refused', `${path} gave the same page twice: its query does not go on from the page before`)
  return { more, place }
}
