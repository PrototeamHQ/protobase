import { peopleEvents } from '@protobase/schema/internal'
import { NetworkError } from '../network-error'
import { peopleTopic, type RelayClient } from '../relay/relay-client'
import type { RelayStatus } from '../relay/relay-types'
import { changePayload, type ChangeTable, type EntryChange } from './change-payload'
import { liveQuery, type LiveQuery } from './live-query'
import { pollQuery } from './poll-query'
import type { Presence, PresenceEvent } from './presence-state'
import type { RealtimeBroadcastPayload, RealtimeChangeFilter, RealtimeChangePayload, RealtimeChannelOptions, RealtimeSendResponse, RealtimeSubscribeStatus } from './realtime-types'
import type { SupabaseRealtimeApi } from './supabase-realtime-api'
import type { LiveUnavailable, SupabaseRest } from './supabase-rest'
import { topicChannel, type TopicChannel } from './topic-channel'

export type RealtimeChannelDeps = {
  relay: Pick<RelayClient, 'follow' | 'status' | 'joinLive' | 'leaveLive' | 'joinTopic' | 'leaveTopic' | 'send' | 'joined'>
  rest: Pick<SupabaseRest, 'live' | 'rows'>
  api: Pick<SupabaseRealtimeApi, 'join' | 'broadcast'>
  /** The `joinKey` of the socket's ticket, which proves a visitor's socket; undefined for a person's. */
  joinKey: () => string | undefined
  /** A live query topic no other query of the client has, `live:<id>`. */
  liveTopic: () => string
  /** Says once per table why it is read again in place of live changes. */
  warn: (unavailable: LiveUnavailable) => void
  now: () => Date
  /** How long `subscribe` waits before it reports `TIMED_OUT`, unless it is given its own. */
  timeoutMs: number
  pollMs?: number
}

type ChannelState = 'closed' | 'joining' | 'joined' | 'errored'
type StatusCallback = (status: RealtimeSubscribeStatus, error?: Error) => void
type ChangeListener = { filter: RealtimeChangeFilter; callback: (payload: RealtimeChangePayload) => void }
type EventListener<T> = { event: string; callback: (payload: T) => void }

// One listener's table, followed over a live query, or by reading it again once the read gives no token.
type Followed = { listener: ChangeListener; table: ChangeTable; key: string[]; query: LiveQuery; poll?: { stop: () => void }; joined: boolean }

export type RealtimeChannel = {
  /** The topic as realtime-js names it, `realtime:<topic>`. */
  readonly topic: string
  readonly state: ChannelState
  on(type: 'postgres_changes', filter: RealtimeChangeFilter, callback: (payload: RealtimeChangePayload) => void): RealtimeChannel
  on(type: 'broadcast', filter: { event: string }, callback: (payload: RealtimeBroadcastPayload) => void): RealtimeChannel
  on(type: 'presence', filter: { event: 'sync' }, callback: () => void): RealtimeChannel
  on(type: 'presence', filter: { event: 'join' }, callback: (payload: Extract<PresenceEvent, { event: 'join' }>) => void): RealtimeChannel
  on(type: 'presence', filter: { event: 'leave' }, callback: (payload: Extract<PresenceEvent, { event: 'leave' }>) => void): RealtimeChannel
  on(type: 'system', filter: Record<string, unknown>, callback: (payload: unknown) => void): RealtimeChannel
  subscribe(callback?: StatusCallback, timeout?: number): RealtimeChannel
  unsubscribe(): Promise<RealtimeSendResponse>
  send(message: { type: string; event: string; payload?: Record<string, unknown> }): Promise<RealtimeSendResponse>
  track(payload: Record<string, unknown>): Promise<RealtimeSendResponse>
  untrack(): Promise<RealtimeSendResponse>
  presenceState(): Record<string, Presence[]>
}

/** A channel with what its client calls on it: `refresh` joins its live queries and topic again, as for a new access token. */
export type ChannelHandle = { channel: RealtimeChannel; refresh: () => void }

// A broadcast through the app that got no answer was not sent.
const unanswered = (error: unknown) => {
  if (error instanceof NetworkError) return false
  throw error
}

/** A listener's filter, `column=operator.value`, as the query parameter of a read that keeps the same rows. */
export const filterParams = (filter: string | undefined): [string, string][] | { error: string } => {
  if (!filter) return []
  const equals = filter.indexOf('=')
  if (equals <= 0 || !/^[a-z]+\./.test(filter.slice(equals + 1))) return { error: `invalid filter ${filter}: write it as column=operator.value` }
  return [[filter.slice(0, equals), filter.slice(equals + 1)]]
}

// Why a listener names no table this client can follow: one table of the public schema, which the reads serve.
const tableError = ({ schema = 'public', table }: RealtimeChangeFilter) => {
  if (schema !== 'public' || !table || table === '*') return `a listener follows one table of the public schema: name it, as in { schema: 'public', table: 'todos' }`
  return
}

/**
 * A realtime-js channel over the app's relay. Each `postgres_changes` listener follows a live query of its table with
 * its filter, from a token `/api/sb/rest/v1` gives for the rows the table's RLS policies let its reader see, and hears
 * its changes as realtime-js payloads. A table that gives no token, such as one whose policy reads other rows, is read
 * again every 30 seconds instead, said once in the console with why and how to rewrite it. A channel with broadcast
 * or presence, or that is private or has no other listener, also joins its topic's channels (`topicChannel`).
 */
export const realtimeChannel = (name: string, options: RealtimeChannelOptions, deps: RealtimeChannelDeps): ChannelHandle => {
  const config = options.config ?? {}
  const changeListeners: ChangeListener[] = []
  const broadcastListeners: EventListener<RealtimeBroadcastPayload>[] = []
  const presenceListeners: EventListener<PresenceEvent>[] = []
  let topic: TopicChannel | undefined
  let topicJoined = false
  let state: ChannelState = 'closed'
  let subscribed = false
  let onStatus: StatusCallback | undefined
  let followed: Followed[] = []
  let unfollow: (() => void) | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  const fail = (reason: string) => {
    if (state === 'closed') return
    state = 'errored'
    onStatus?.('CHANNEL_ERROR', new Error(reason))
  }
  // Every listener and the topic are joined: the channel is subscribed, also again once what failed recovered.
  const settle = () => {
    if ((state !== 'joining' && state !== 'errored') || followed.some((one) => !one.joined) || (topic && !topicJoined)) return
    state = 'joined'
    clearTimeout(timer)
    onStatus?.('SUBSCRIBED')
  }
  const joinAll = () => {
    for (const one of followed) if (!one.poll) void one.query.join()
    void topic?.join()
  }

  const hear = (one: Followed, payloads: (RealtimeChangePayload | undefined)[]) => {
    const { filter, callback } = one.listener
    for (const payload of payloads) {
      // A callback may unsubscribe the channel: the rest of the batch is no longer its.
      if (state === 'closed') return
      if (payload && (filter.event === '*' || filter.event === payload.eventType)) callback(payload)
    }
  }

  // The table gives no token: its live query ends, and its rows are read again instead.
  const poll = (one: Followed, unavailable: LiveUnavailable, params: [string, string][]) => {
    if (one.poll || state === 'closed') return
    deps.warn({ ...unavailable, table: unavailable.table || `public.${one.table.name}` })
    deps.relay.leaveLive(one.query.topic)
    one.poll = pollQuery({
      table: one.table,
      key: one.key,
      read: (limit) => deps.rest.rows(one.table.name, params, limit),
      now: deps.now,
      onChanges: (changes) => hear(one, changes),
      onReady: () => {
        one.joined = true
        settle()
      },
      onFailed: (reason) => {
        one.joined = false
        fail(reason)
      },
      ...(deps.pollMs !== undefined && { everyMs: deps.pollMs }),
    })
  }

  const follow = (listener: ChangeListener, params: [string, string][]): Followed => {
    const table = listener.filter.table!
    const one: Followed = {
      listener,
      table: { schema: 'public', name: table, columns: {} },
      key: [],
      joined: false,
      query: liveQuery({
        relay: deps.relay,
        topic: deps.liveTopic(),
        read: () => deps.rest.live(table, params),
        onColumns: ({ key, columns }) => {
          one.key = key
          one.table = { ...one.table, columns }
        },
        onChanges: (changes: EntryChange[]) => hear(one, changes.map((change) => changePayload(one.table, change, deps.now()))),
        onJoined: () => {
          one.joined = true
          settle()
        },
        onFailed: (reason) => {
          one.joined = false
          fail(reason)
        },
        onUnavailable: (unavailable) => poll(one, unavailable, params),
      }),
    }
    return one
  }

  const hearStatus = (status: RelayStatus) => {
    if (state === 'closed') return
    // What was joined on the relay is joined again on a new socket; polled tables need no socket.
    for (const one of followed) if (!one.poll) one.joined = false
    topicJoined = false
    if (status === 'ended') return fail('the relay ended the connection, as it does for an app without a relay or a sign-in session that ended')
    if (status === 'open') {
      state = 'joining'
      joinAll()
      // A channel that only polls has nothing to join.
      return settle()
    }
    fail('the connection to the relay dropped')
  }

  // The topic's channels, for a channel that broadcasts, has presence or is private, or has nothing else to follow.
  const topicOf = () => {
    const wanted = broadcastListeners.length > 0 || presenceListeners.length > 0 || config.broadcast !== undefined || config.presence !== undefined || config.private === true || changeListeners.length === 0
    if (!wanted) return
    return topicChannel({
      name,
      config,
      relay: deps.relay,
      api: deps.api,
      joinKey: deps.joinKey,
      timeoutMs: deps.timeoutMs,
      onBroadcast: (payload) => {
        for (const listener of broadcastListeners) if (listener.event === '*' || listener.event === payload.event) listener.callback(payload)
      },
      onPresence: (event) => {
        for (const listener of presenceListeners) if (listener.event === event.event) listener.callback(event)
      },
      onJoined: () => {
        topicJoined = true
        settle()
      },
      onFailed: (reason) => {
        topicJoined = false
        fail(reason)
      },
    })
  }

  const start = () => {
    const listeners: { listener: ChangeListener; params: [string, string][] }[] = []
    for (const listener of changeListeners) {
      const error = tableError(listener.filter)
      if (error) return fail(error)
      const params = filterParams(listener.filter.filter)
      if ('error' in params) return fail(params.error)
      listeners.push({ listener, params })
    }
    followed = listeners.map(({ listener, params }) => follow(listener, params))
    topic = topicOf()
    unfollow = deps.relay.follow({
      onLive: ({ topic: live, event, payload }) => followed.find((one) => one.query.topic === live)?.query.hear(event, payload),
      onTopic: ({ topic: channel, event, payload }) => {
        if (topic?.owns(channel)) topic.hear(event, payload)
      },
      onStatus: hearStatus,
      // The person's access changed: each query joins again with a token of what they may read now.
      onPublished: ({ channel, event }) => {
        if (channel === peopleTopic && event === peopleEvents.refresh && state !== 'closed') joinAll()
      },
    })
    if (deps.relay.status() === 'open') joinAll()
  }

  const channel: RealtimeChannel = {
    topic: `realtime:${name}`,
    get state() {
      return state
    },
    on: (type: string, filter: Record<string, unknown>, callback: (payload: never) => void) => {
      if (type === 'postgres_changes') changeListeners.push({ filter: filter as RealtimeChangeFilter, callback: callback as ChangeListener['callback'] })
      if (type === 'broadcast') broadcastListeners.push({ event: String(filter.event), callback: callback as (payload: RealtimeBroadcastPayload) => void })
      if (type === 'presence') presenceListeners.push({ event: String(filter.event), callback: callback as (payload: PresenceEvent) => void })
      return channel
    },
    subscribe: (callback, timeout = deps.timeoutMs) => {
      if (subscribed) throw new Error("tried to subscribe multiple times. 'subscribe' can only be called a single time per channel instance")
      subscribed = true
      onStatus = callback
      state = 'joining'
      timer = setTimeout(() => state === 'joining' && onStatus?.('TIMED_OUT'), timeout)
      start()
      return channel
    },
    unsubscribe: async () => {
      if (state === 'closed') return 'ok'
      state = 'closed'
      clearTimeout(timer)
      for (const one of followed) {
        one.poll?.stop()
        one.query.stop()
      }
      topic?.stop()
      unfollow?.()
      onStatus?.('CLOSED')
      return 'ok'
    },
    send: async ({ type, event, payload = {} }) => {
      if (type !== 'broadcast') return 'error'
      if (topic) return topic.send(event, payload)
      // Not subscribed: through the app, as realtime-js sends it then.
      return (await deps.api.broadcast({ topic: name, event, payload, private: config.private === true }).catch(unanswered)) ? 'ok' : 'error'
    },
    track: async (payload) => (topic ? topic.track(payload) : 'error'),
    untrack: async () => (topic ? topic.untrack() : 'error'),
    presenceState: () => topic?.presenceState() ?? {},
  }
  return {
    channel,
    refresh: () => {
      if (state !== 'closed' && subscribed) joinAll()
    },
  }
}
