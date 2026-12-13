import { NetworkError } from '../network-error'
import type { RelayClient } from '../relay/relay-client'
import { RelayRefusal } from '../relay/relay-types'
import { rejoinLimit } from '../relay/rejoin-limit'
import type { EntryChange } from './change-payload'
import { ReadRefused, type LiveColumns, type LiveRead, type LiveUnavailable } from './supabase-rest'

export type LiveQueryOptions = {
  relay: Pick<RelayClient, 'joinLive' | 'leaveLive'>
  /** The topic, `live:<id>`, of the query's own. */
  topic: string
  /** A fresh live read of the query's rows: its token, or why there is none, and the table's columns. */
  read: () => Promise<LiveRead>
  /** The table's key and columns, each time a read names them. */
  onColumns: (columns: LiveColumns) => void
  /** Each transaction's changes the query matched. */
  onChanges: (changes: EntryChange[]) => void
  /** The relay registered the query. */
  onJoined: () => void
  /** The query cannot be followed, with why; it is joined again only by `join`. */
  onFailed: (reason: string) => void
  /** How long a query revoked again and again waits before it joins again. */
  rejoinMs?: number
  /** The read gives no live token, with why: the rows are to be read again instead. */
  onUnavailable: (unavailable: LiveUnavailable) => void
}

// Why a live read failed, for an answer or no answer; anything else is no failure of the read.
const readFailure = (error: unknown) => {
  if (error instanceof ReadRefused || error instanceof NetworkError) return { failed: error.message }
  throw error
}

/**
 * One live query on the relay's socket: joined with the token of a fresh read, resumed after the cursor of the last
 * change heard of when the token expires or `join` is called again, as after a reconnect, and from a new read when the
 * changes service no longer has every change since then, or revoked the query, as when a release changed the app's
 * access rules; a query revoked again and again waits `rejoinMs` first (`rejoinLimit`), and one whose sign-in session
 * ended fails, as its read is refused or says so (`ended`). A join that a later one overtook changes nothing, and a
 * join cancels the wait.
 */
export const liveQuery = ({ relay, topic, read, onColumns, onChanges, onJoined, onFailed, onUnavailable, rejoinMs = 30_000 }: LiveQueryOptions) => {
  let cursor: string | undefined
  let attempt = 0
  let stopped = false
  let waiting: ReturnType<typeof setTimeout> | undefined
  const rejoins = rejoinLimit()

  const join = async () => {
    const current = ++attempt
    clearTimeout(waiting)
    const answer = await read().catch(readFailure)
    if (stopped || current !== attempt) return
    if ('failed' in answer) return onFailed(answer.failed)
    if (answer.unavailable?.ended) return onFailed(answer.unavailable.reason)
    if (answer.columns) onColumns(answer.columns)
    if (!answer.token) return onUnavailable(answer.unavailable ?? { table: '', reason: 'the read gave no live token', hint: '' })
    const refusal = await relay.joinLive(topic, { live: answer.token, ...(cursor !== undefined && { cursor }) }).then(
      () => undefined,
      (error: unknown) => {
        if (error instanceof RelayRefusal) return error.reason
        throw error
      },
    )
    if (stopped || current !== attempt) return
    // The socket dropped meanwhile: the channel joins again once it is back.
    if (refusal === 'disconnected') return
    if (refusal !== undefined) return onFailed(refusal)
    onJoined()
  }

  const hear = (event: string, payload: Record<string, unknown>) => {
    if (stopped) return
    if (event === 'change' && typeof payload.cursor === 'string' && Array.isArray(payload.changes)) {
      cursor = payload.cursor
      return onChanges(payload.changes as EntryChange[])
    }
    // The changes service dropped: the relay registers the query again after its last cursor once it is back.
    if (event !== 'phx_close') return
    // `revoked`, `gap`, `refused` or another end: the changes since the cursor are not all there, or not the caller's
    // to hear, so it starts from a new read.
    if (payload.reason !== 'expired') cursor = undefined
    if (payload.reason === 'revoked' && !rejoins()) {
      // A join under way would end the wait it did not start, and the query's joined state with it.
      attempt += 1
      waiting = setTimeout(() => void join(), rejoinMs)
      return
    }
    void join()
  }

  return {
    topic,
    join,
    /** A frame on the query's topic. */
    hear,
    /** Leaves the topic, which unregisters the query. */
    stop: () => {
      stopped = true
      clearTimeout(waiting)
      relay.leaveLive(topic)
    },
  }
}

export type LiveQuery = ReturnType<typeof liveQuery>
