/** A channel's subscription status, as realtime-js names it. */
export type RealtimeSubscribeStatus = 'SUBSCRIBED' | 'TIMED_OUT' | 'CLOSED' | 'CHANNEL_ERROR'

/** What `send`, `track`, `untrack` and `unsubscribe` resolve to, as in realtime-js. */
export type RealtimeSendResponse = 'ok' | 'timed out' | 'error'

export type RealtimeChangeEvent = 'INSERT' | 'UPDATE' | 'DELETE'

/** A `postgres_changes` listener's filter: the table's `schema` (`public` by default), `table` (every live one when left out), `event` and `filter`. */
export type RealtimeChangeFilter = { event: RealtimeChangeEvent | '*'; schema?: string; table?: string; filter?: string }

/** What a `postgres_changes` listener gets, as realtime-js hands it on. */
export type RealtimeChangePayload = {
  schema: string
  table: string
  /** When the client received the change: the relay does not pass on its commit time. */
  commit_timestamp: string
  eventType: RealtimeChangeEvent
  new: Record<string, unknown>
  old: Record<string, unknown>
  errors: null
}

/** What a `broadcast` listener gets: the event another client sent on the channel and its payload. */
export type RealtimeBroadcastPayload = { type: 'broadcast'; event: string; payload: Record<string, unknown> }

/** A channel's options, as realtime-js takes them. Presence is not supported; `broadcast.self` is not either. */
export type RealtimeChannelOptions = { config?: { broadcast?: { self?: boolean; ack?: boolean }; presence?: { key?: string; enabled?: boolean }; private?: boolean } }
