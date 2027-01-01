import type { KeyValue } from '@protobase/schema'
import { peopleEvents } from '@protobase/schema/internal'
import { isLiveEntry } from './live-entry'
import { liveTopicPrefix, peopleTopic, type RelayClient } from './relay-client'
import { RelayRefusal } from './relay-types'

/**
 * One changed row of a list query's live topic, as the changes service sends it: its key, its values where the query
 * holds the row (`new`), by column and as Postgres writes them in text, and what the change did to the query's rows:
 * `enter` or `update` keeps the row with these values, `leave` takes it out, also on a delete.
 */
export type QueryRowChange = { key: Record<string, KeyValue>; values?: Record<string, unknown>; effect: 'enter' | 'update' | 'leave' }

/** An entry's change as the changes service shapes it; an insert's may hold its key only among its values. */
type EntryChange = { key?: Record<string, KeyValue>; new?: Record<string, unknown>; subscriptions?: Array<{ effect: QueryRowChange['effect'] }> }

/** The row changes of one entry: each change once, with the effect its subscription had, a change with none skipped. */
export const queryRowChanges = (changes: readonly EntryChange[]): QueryRowChange[] =>
  changes.flatMap((change) => {
    const effect = change.subscriptions?.[0]?.effect
    if (!effect) return []
    return [{ key: change.key ?? {}, ...(change.new && effect !== 'leave' && { values: change.new }), effect }]
  })

export type RelayQueryOptions = {
  relay: Pick<RelayClient, 'follow' | 'status' | 'joinLive' | 'leaveLive'>
  /** The topic's own name, after `live:`, unique to the query on the page. */
  topic: string
  /** The live token of the query's latest read, which its rows came from. */
  token: string
  /** Each transaction's changed rows, in order. */
  onRows: (rows: QueryRowChange[]) => void
  /**
   * The topic cannot carry on from the read the page holds: refused, closed by the relay or the changes service, the
   * socket connected again after a drop or a renewal, or the person's access changed, which the token holds as it was.
   * Read the query again, which gives a fresh token to follow it with.
   */
  onStale: () => void
  /**
   * The relay's changes service refused the query, as it will refuse the same query read again, such as one it cannot
   * look up: the page follows it some other way, such as by reading it again from time to time. Without it, a refused
   * query is stale too.
   */
  onRefused?: () => void
}

// The reason the relay closes a live topic with when its changes service refused the query.
const refusedReason = 'refused'

const reasonOf = (payload: unknown) => (payload && typeof payload === 'object' && 'reason' in payload ? (payload as { reason: unknown }).reason : undefined)

/**
 * Follows one list query on the relay's socket: joins its own live topic with the token of its read, which the relay
 * registers from that read's snapshot, so every change after the read arrives, as the rows the query's fields hold.
 * Unlike `relay.live`, which reads a resource again on any change, the page changes what it shows from the rows. Ends
 * with the returned function, which leaves the topic.
 */
export const relayQuery = ({ relay, topic, token, onRows, onStale, onRefused = onStale }: RelayQueryOptions) => {
  const name = `${liveTopicPrefix}${topic}`
  let current = true
  const end = (then: () => void) => {
    if (!current) return
    current = false
    then()
  }
  const stale = () => end(onStale)
  let joined = false
  // Joins once the socket is open; a refusal, such as one while it went down, leaves the read the page holds behind.
  const join = () => {
    joined = true
    relay.joinLive(name, { live: token }).catch((error: unknown) => {
      if (!(error instanceof RelayRefusal)) throw error
      stale()
    })
  }
  const unfollow = relay.follow({
    onLive: ({ topic: heard, event, payload }) => {
      if (heard !== name || !current) return
      if (event === 'change' && isLiveEntry(payload)) return onRows(queryRowChanges(payload.changes as EntryChange[]))
      if (event === 'phx_close' && reasonOf(payload) === refusedReason) return end(onRefused)
      if (event === 'phx_close' || event === 'phx_error') stale()
    },
    // A socket that opens after the one joined, such as after `renew`, holds no topic of it: changes went by unheard.
    onStatus: (status) => {
      if (status !== 'open' || !current) return
      if (joined) stale()
      else join()
    },
    // Back after a drop: changes went by unheard.
    onResync: stale,
    onJoined: stale,
    // The person's access changed: the token keeps the access it was sealed with.
    onPublished: ({ channel, event }) => {
      if (channel === peopleTopic && event === peopleEvents.refresh) stale()
    },
  })
  if (relay.status() === 'open') join()
  return () => {
    current = false
    unfollow()
    relay.leaveLive(name)
  }
}
