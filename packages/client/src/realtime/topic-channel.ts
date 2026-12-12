import { NetworkError } from '../network-error'
import type { RelayClient } from '../relay/relay-client'
import { RelayRefusal } from '../relay/relay-types'
import { presenceState, type PresenceEvent } from './presence-state'
import type { RealtimeBroadcastPayload, RealtimeChannelOptions, RealtimeSendResponse } from './realtime-types'
import { JoinRefused, type SupabaseRealtimeApi, type TopicJoin } from './supabase-realtime-api'

export type TopicChannelOptions = {
  /** The topic as supabase-js names it, without `realtime:`. */
  name: string
  config: NonNullable<RealtimeChannelOptions['config']>
  relay: Pick<RelayClient, 'joinTopic' | 'leaveTopic' | 'send' | 'joined'>
  api: Pick<SupabaseRealtimeApi, 'join' | 'broadcast'>
  /** The `joinKey` of the socket's ticket, which proves a visitor's socket; undefined for a person's. */
  joinKey: () => string | undefined
  /** How long `send` with `ack` and `track` wait for the relay. */
  timeoutMs: number
  onBroadcast: (payload: RealtimeBroadcastPayload) => void
  onPresence: (event: PresenceEvent) => void
  /** The app joined the socket to the topic's channels, and the socket joined them. */
  onJoined: () => void
  /** The topic cannot be joined, with why, such as Supabase's message for a private topic the caller may not read. */
  onFailed: (reason: string) => void
}

// Why a join failed, for an answer or no answer; anything else is no failure of the join.
const joinFailure = (error: unknown) => {
  if (error instanceof JoinRefused || error instanceof NetworkError) return { failed: error.message }
  throw error
}

// A broadcast through the app that got no answer was not sent.
const unreached = (error: unknown) => {
  if (error instanceof NetworkError) return false
  throw error
}

// The relay's answer to what was sent: `ok`, `error` once refused, `timed out` once it waited too long.
const answered = (sent: Promise<void>, timeoutMs: number): Promise<RealtimeSendResponse> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<RealtimeSendResponse>((resolve) => {
    timer = setTimeout(() => resolve('timed out'), timeoutMs)
  })
  const answer = sent.then(
    (): RealtimeSendResponse => 'ok',
    (error: unknown): RealtimeSendResponse => {
      if (error instanceof RelayRefusal) return 'error'
      throw error
    },
  )
  return Promise.race([answer, late]).finally(() => clearTimeout(timer))
}

/**
 * A supabase-js topic's broadcasts and presence over the app's relay: the app joins the socket to the topic's channels,
 * as its policies allow for a private topic, and the socket joins them, again after each reconnect and with each new
 * access token. Others' broadcasts and the app's and the database's own come to `onBroadcast`, and the presences
 * to `onPresence`. A broadcast sent before the channels are joined goes through the app instead, as realtime-js does.
 */
export const topicChannel = ({ name, config, relay, api, joinKey, timeoutMs, onBroadcast, onPresence, onJoined, onFailed }: TopicChannelOptions) => {
  const isPrivate = config.private === true
  const presenceKey = config.presence?.key
  const presence = presenceState(onPresence)
  let parts: TopicJoin | undefined
  let attempt = 0
  let stopped = false

  const channels = (join: TopicJoin | undefined) => [...new Set([join?.broadcast.channel, join?.presence.channel].filter((channel): channel is string => typeof channel === 'string'))]
  const payloadOf = (channel: string, join: TopicJoin) => (channel === join.presence.channel && presenceKey ? { presence: { key: presenceKey } } : {})

  const join = async () => {
    const current = ++attempt
    const answer = await api.join(name, isPrivate, joinKey()).catch(joinFailure)
    if (stopped || current !== attempt) return
    if ('failed' in answer) return onFailed(answer.failed)
    for (const channel of channels(parts)) if (!channels(answer).includes(channel)) relay.leaveTopic(channel)
    // The presences were of a channel the socket no longer has, as for an access token that may read less.
    if (parts?.presence.channel && parts.presence.channel !== answer.presence.channel) presence.leaveAll()
    parts = answer
    const refusals = await Promise.all(
      channels(answer)
        .filter((channel) => !relay.joined(channel))
        .map((channel) =>
          relay.joinTopic(channel, payloadOf(channel, answer)).then(
            () => undefined,
            (error: unknown) => {
              if (error instanceof RelayRefusal) return error.reason
              throw error
            },
          ),
        ),
    )
    if (stopped || current !== attempt) return
    // The socket dropped meanwhile: the topic joins again once it is back.
    if (refusals.includes('disconnected')) return
    const refusal = refusals.find((reason) => reason !== undefined)
    if (refusal !== undefined) return onFailed(refusal)
    onJoined()
  }

  const hear = (event: string, payload: Record<string, unknown>) => {
    if (stopped) return
    if (presence.hear(event, payload)) return
    // The relay took the socket off a channel, as when the app did for an access token that may read less: ask the app again.
    if (event === 'phx_close' || event === 'phx_error') return void join()
    if (event === 'client_event') {
      if (typeof payload.event === 'string' && typeof payload.payload === 'object' && payload.payload !== null) onBroadcast({ type: 'broadcast', event: payload.event, payload: payload.payload as Record<string, unknown> })
      return
    }
    onBroadcast({ type: 'broadcast', event, payload })
  }

  return {
    join,
    /** Whether a frame's topic is one of the topic's channels. */
    owns: (topic: string) => channels(parts).includes(topic),
    hear,
    /** Sends a broadcast to the topic's other sockets, and to its own listeners with `self`; with `ack`, once the relay took it. */
    send: async (event: string, payload: Record<string, unknown>): Promise<RealtimeSendResponse> => {
      const channel = parts?.broadcast.channel
      if (!channel || !relay.joined(channel)) return (await api.broadcast({ topic: name, event, payload, private: isPrivate }).catch(unreached)) ? 'ok' : 'error'
      if (config.broadcast?.self) onBroadcast({ type: 'broadcast', event, payload })
      const sent = relay.send(channel, event, payload)
      if (config.broadcast?.ack) return answered(sent, timeoutMs)
      sent.catch(() => {})
      return 'ok'
    },
    /** Lists or replaces this socket's presence on the topic. */
    track: async (payload: Record<string, unknown>): Promise<RealtimeSendResponse> => {
      const channel = parts?.presence.channel
      if (!channel) return 'error'
      return answered(relay.send(channel, 'presence_track', payload), timeoutMs)
    },
    /** Takes this socket's presence off the topic. */
    untrack: async (): Promise<RealtimeSendResponse> => {
      const channel = parts?.presence.channel
      if (!channel) return 'error'
      return answered(relay.send(channel, 'presence_untrack', {}), timeoutMs)
    },
    presenceState: presence.list,
    /** Leaves the topic's channels. */
    stop: () => {
      stopped = true
      for (const channel of channels(parts)) relay.leaveTopic(channel)
      presence.clear()
    },
  }
}

export type TopicChannel = ReturnType<typeof topicChannel>
