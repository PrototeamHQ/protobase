import { createContext, useContext } from 'react'
import type { Batched } from '../../live/page-batches'
import type { Planned } from './planned'

/**
 * What a page's batched reads hold for the record a tree draws in, for the blocks of `blocks`, by their place in the
 * tree: `undefined` while they read. With `only`, as in a card, its every block draws from them alone, and one they hold
 * nothing for draws none; else a block outside `blocks` reads as it would without them.
 */
export type BatchedScope = { reads: Batched | undefined; blocks: ReadonlySet<string>; only: boolean }

const BatchedContext = createContext<BatchedScope | undefined>(undefined)

/** Puts the batched reads of the record a tree draws in around it, such as a card's, or a list's later page's record's. */
export const BatchedReads = BatchedContext.Provider

/** The batched reads around a block; `undefined` outside them. */
export const useBatched = () => useContext(BatchedContext)

const none: Planned = { isPending: false, error: null, rows: [] }

/**
 * The block `id`'s batched read for its record as a planned read: its rows or its count, pending while they read, none
 * when the page read none for it; `undefined` for a block the reads leave to itself.
 */
export const batchedPlanned = ({ reads, blocks, only }: BatchedScope, id: string | undefined): Planned | undefined => {
  if (id === undefined || !(only || blocks.has(id))) return only ? none : undefined
  if (!reads) return { ...none, isPending: true }
  const read = reads[id]
  if (!read) return { ...none, batched: true }
  if ('error' in read) return { ...none, batched: true, error: read.error instanceof Error ? read.error : new Error(String(read.error)) }
  if ('total' in read) return { ...none, batched: true, total: read.total }
  return { ...none, batched: true, rows: read.rows, ...(read.labels && { labels: read.labels }) }
}
