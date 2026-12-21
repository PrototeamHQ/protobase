import type { Client } from '@protobase/client'
import type { BoardCallsModel, KeyValue } from '@protobase/schema'

/** What a board drop's write gets: the card's record key, the column it was dropped on, and the API. */
export type BoardDropContext = {
  /** The record's key as the API takes it. */
  recordKey: KeyValue | readonly KeyValue[]
  /** The value of the column the card was dropped on. */
  to: string
  client: Client
}

/** What undoes a board drop's write. */
export type BoardDropUndo = () => Promise<void>

/** A board drop's write for one column, in place of saving the record's `by`, and what undoes it, when it can be undone. */
export type BoardDropWrite = (context: BoardDropContext) => Promise<BoardDropUndo | void>

/** By the value of each column that takes a card, what a drop there writes. A card in or dropped on another column stays in its column. */
export type BoardDrop = Record<string, BoardDropWrite>

/**
 * The writes of a list's `drag: { board: { calls } }`: a drop on a column it names calls that column's API function
 * with `{ key, to }`, the record's key and the column's value, and its **Undo** calls the column's `undo` with the same.
 */
export const callsDrop = ({ calls }: BoardCallsModel): BoardDrop =>
  Object.fromEntries(
    Object.entries(calls).map(([column, { call, undo }]): [string, BoardDropWrite] => [
      column,
      async ({ recordKey, to, client }) => {
        const body = { key: recordKey, to }
        await client.invoke(call, { method: 'POST', body })
        if (undo === undefined) return
        return async () => {
          await client.invoke(undo, { method: 'POST', body })
        }
      },
    ]),
  )

/** The write a drop on the column of `value` performs, if that column takes cards. */
export const dropWrite = (drop: BoardDrop, value: string | null) => (value !== null && Object.hasOwn(drop, value) ? drop[value] : undefined)
