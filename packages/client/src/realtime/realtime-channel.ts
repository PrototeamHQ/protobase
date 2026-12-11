import type { ResourceModel } from '@protobase/schema'
import { peopleEvents } from '@protobase/schema/internal'
import { isApiError } from '../problem'
import { NetworkError } from '../network-error'
import { peopleTopic, type RelayClient } from '../relay/relay-client'
import { RelayRefusal, type RelayEvent, type RelayStatus } from '../relay/relay-types'
import { changePayload, type EntryChange } from './change-payload'
import { changeQueries, type ChangeQuery } from './change-queries'
import { liveQuery, type LiveQuery } from './live-query'
import type { RealtimeBroadcastPayload, RealtimeChangeFilter, RealtimeChangePayload, RealtimeChannelOptions, RealtimeSendResponse, RealtimeSubscribeStatus } from './realtime-types'

export type RealtimeChannelDeps = {
  relay: Pick<RelayClient, 'follow' | 'status' | 'joinLive' | 'leaveLive' | 'join' | 'send'>
  /** The resources the caller may read, as `/meta` gives them. */
  resources: () => Promise<readonly ResourceModel[]>
  /** A fresh live token of a read of `resource` with the list `filter`, or undefined when the read gives none. */
  token: (resource: string, filter: string | undefined) => Promise<string | undefined>
  /** A live query topic no other query of the client has, `live:<id>`. */
  liveTopic: () => string
  now: () => Date
  /** How long `subscribe` waits before it reports `TIMED_OUT`, unless it is given its own. */
  timeoutMs: number
}

type ChannelState = 'closed' | 'joining' | 'joined' | 'errored'
type StatusCallback = (status: RealtimeSubscribeStatus, error?: Error) => void
type ChangeListener = { filter: RealtimeChangeFilter; callback: (payload: RealtimeChangePayload) => void }
type BroadcastListener = { event: string; callback: (payload: RealtimeBroadcastPayload) => void }
type Followed = ChangeQuery & { query: LiveQuery; joined: boolean }

export type RealtimeChannel = {
  /** The topic as realtime-js names it, `realtime:<topic>`. */
  readonly topic: string
  readonly state: ChannelState
  on(type: 'postgres_changes', filter: RealtimeChangeFilter, callback: (payload: RealtimeChangePayload) => void): RealtimeChannel
  on(type: 'broadcast', filter: { event: string }, callback: (payload: RealtimeBroadcastPayload) => void): RealtimeChannel
  on(type: 'presence' | 'system', filter: Record<string, unknown>, callback: (payload: unknown) => void): RealtimeChannel
  subscribe(callback?: StatusCallback, timeout?: number): RealtimeChannel
  unsubscribe(): Promise<RealtimeSendResponse>
  send(message: { type: string; event: string; payload?: Record<string, unknown> }): Promise<RealtimeSendResponse>
  track(payload: Record<string, unknown>): Promise<RealtimeSendResponse>
  untrack(): Promise<RealtimeSendResponse>
  presenceState(): Record<string, never>
}

// Why the resources could not be read, for an answer or no answer; anything else is no failure of the read.
const readFailure = (error: unknown) => {
  if (isApiError(error) || error instanceof NetworkError) return { error: error.message }
  throw error
}

/**
 * A realtime-js channel over the app's relay. Each `postgres_changes` listener follows a live query of each live
 * resource its table names, with its filter as the resource's list filter, and hears its changes as realtime-js
 * payloads. `broadcast` listeners hear the events other clients send on the relay channel of the same name, such as
 * `conversations/7`, which the channel joins when it has them or `config.broadcast`; `send` sends one there. Presence
 * has no equivalent on the relay: a channel with presence fails to subscribe, and `track` answers `error`.
 */
export const realtimeChannel = (name: string, options: RealtimeChannelOptions, deps: RealtimeChannelDeps): RealtimeChannel => {
  const changeListeners: ChangeListener[] = []
  const broadcastListeners: BroadcastListener[] = []
  let presence = options.config?.presence?.key !== undefined || options.config?.presence?.enabled === true
  let state: ChannelState = 'closed'
  let subscribed = false
  let onStatus: StatusCallback | undefined
  let followed: Followed[] = []
  let broadcastJoined = false
  let unfollow: (() => void) | undefined
  let leaveRelayChannel: (() => void) | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  const joinsRelayChannel = () => broadcastListeners.length > 0 || options.config?.broadcast !== undefined

  const fail = (reason: string) => {
    if (state === 'closed') return
    state = 'errored'
    onStatus?.('CHANNEL_ERROR', new Error(reason))
  }
  const settle = () => {
    if (state !== 'joining' || followed.some((one) => !one.joined) || (joinsRelayChannel() && !broadcastJoined)) return
    state = 'joined'
    clearTimeout(timer)
    onStatus?.('SUBSCRIBED')
  }
  const joinAll = () => {
    for (const one of followed) void one.query.join()
  }

  const deliver = ({ listener, resource }: ChangeQuery, changes: EntryChange[]) => {
    const { filter, callback } = changeListeners[listener]!
    for (const change of changes) {
      const payload = changePayload(resource, change, deps.now())
      if (payload && (filter.event === '*' || filter.event === payload.eventType)) callback(payload)
    }
  }
  const hearEvent = (event: RelayEvent) => {
    if (event.channel !== name) return
    for (const { event: wanted, callback } of broadcastListeners) if (wanted === '*' || wanted === event.event) callback({ type: 'broadcast', event: event.event, payload: event.payload })
  }
  const hearStatus = (status: RelayStatus) => {
    if (state === 'closed') return
    if (status === 'ended') return fail('the relay ended the connection, as it does for an app without a relay or a sign-in session that ended')
    if (status === 'open') {
      state = 'joining'
      return joinAll()
    }
    for (const one of followed) one.joined = false
    broadcastJoined = false
    fail('the connection to the relay dropped')
  }

  const follow = (queries: ChangeQuery[]) => {
    followed = queries.map((query) => {
      const one: Followed = {
        ...query,
        joined: false,
        query: liveQuery({
          relay: deps.relay,
          topic: deps.liveTopic(),
          token: () => deps.token(query.resource.name, query.filter),
          onChanges: (changes) => deliver(query, changes),
          onJoined: () => {
            one.joined = true
            settle()
          },
          onFailed: fail,
        }),
      }
      return one
    })
    unfollow = deps.relay.follow({
      onLive: ({ topic, event, payload }) => followed.find((one) => one.query.topic === topic)?.query.hear(event, payload),
      onEvent: hearEvent,
      onStatus: hearStatus,
      // The person's access changed: each query joins again with a token of what they may read now.
      onPublished: ({ channel, event }) => {
        if (channel === peopleTopic && event === peopleEvents.refresh && state !== 'closed') joinAll()
      },
    })
    if (joinsRelayChannel()) {
      leaveRelayChannel = deps.relay.join(name, () => {
        broadcastJoined = true
        settle()
      })
    }
    if (deps.relay.status() === 'open') joinAll()
  }

  const start = async () => {
    if (presence) return fail('presence is not supported: the relay keeps who is online per person, not per channel')
    const resources = changeListeners.length > 0 ? await deps.resources().catch(readFailure) : []
    if (state === 'closed') return
    if ('error' in resources) return fail(resources.error)
    const queries = changeQueries(resources, changeListeners.map((listener) => listener.filter))
    if ('error' in queries) return fail(queries.error)
    if (queries.length > 0 || joinsRelayChannel()) follow(queries)
    settle()
  }

  const channel: RealtimeChannel = {
    topic: `realtime:${name}`,
    get state() {
      return state
    },
    on: (type: string, filter: Record<string, unknown>, callback: (payload: never) => void) => {
      if (type === 'postgres_changes') changeListeners.push({ filter: filter as RealtimeChangeFilter, callback: callback as ChangeListener['callback'] })
      if (type === 'broadcast') broadcastListeners.push({ event: String(filter.event ?? '*'), callback: callback as BroadcastListener['callback'] })
      if (type === 'presence') presence = true
      return channel
    },
    subscribe: (callback, timeout = deps.timeoutMs) => {
      if (subscribed) throw new Error("tried to subscribe multiple times. 'subscribe' can only be called a single time per channel instance")
      subscribed = true
      onStatus = callback
      state = 'joining'
      timer = setTimeout(() => state === 'joining' && onStatus?.('TIMED_OUT'), timeout)
      void start()
      return channel
    },
    unsubscribe: async () => {
      if (state === 'closed') return 'ok'
      state = 'closed'
      clearTimeout(timer)
      for (const one of followed) one.query.stop()
      leaveRelayChannel?.()
      unfollow?.()
      onStatus?.('CLOSED')
      return 'ok'
    },
    send: async ({ type, event, payload = {} }) => {
      if (type !== 'broadcast') return 'error'
      return deps.relay.send(name, event, payload).then(
        () => 'ok' as const,
        (error: unknown) => {
          if (error instanceof RelayRefusal) return 'error' as const
          throw error
        },
      )
    },
    track: async () => 'error',
    untrack: async () => 'error',
    presenceState: () => ({}),
  }
  return channel
}
