import { isApiError } from '../problem'
import { NetworkError } from '../network-error'
import type { RelayClient } from '../relay/relay-client'
import { RelayRefusal } from '../relay/relay-types'
import type { EntryChange } from './change-payload'

export type LiveQueryOptions = {
  relay: Pick<RelayClient, 'joinLive' | 'leaveLive'>
  /** The topic, `live:<id>`, of the query's own. */
  topic: string
  /** A fresh live token of the query's read, or undefined when the read gives none. */
  token: () => Promise<string | undefined>
  /** Each transaction's changes the query matched. */
  onChanges: (changes: EntryChange[]) => void
  /** The relay registered the query. */
  onJoined: () => void
  /** The query cannot be followed, with why; it is joined again only by `join`. */
  onFailed: (reason: string) => void
}

// Why a token read failed, for an answer or no answer; anything else is no failure of the read.
const readFailure = (error: unknown) => {
  if (isApiError(error) || error instanceof NetworkError) return { failed: error.message }
  throw error
}

/**
 * One live query on the relay's socket: joined with the token of a fresh read, resumed after the cursor of the last
 * change heard of when the token expires or `join` is called again, as after a reconnect, and from a new read when the
 * changes service no longer has every change since then. A join that a later one overtook changes nothing.
 */
export const liveQuery = ({ relay, topic, token, onChanges, onJoined, onFailed }: LiveQueryOptions) => {
  let cursor: string | undefined
  let attempt = 0
  let stopped = false

  const join = async () => {
    const current = ++attempt
    const live = await token().catch(readFailure)
    if (stopped || current !== attempt) return
    if (typeof live === 'object') return onFailed(live.failed)
    if (!live) return onFailed('the read of this table and filter gives no live token, so its changes cannot be followed')
    const refusal = await relay.joinLive(topic, { live, ...(cursor !== undefined && { cursor }) }).then(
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
    if (payload.reason === 'revoked') return onFailed('the sign-in session ended')
    // `gap`, `refused` or another end: the changes since the cursor are not all there, so it starts from a new read.
    if (payload.reason !== 'expired') cursor = undefined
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
      relay.leaveLive(topic)
    },
  }
}

export type LiveQuery = ReturnType<typeof liveQuery>
