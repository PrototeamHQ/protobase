import type { RelayClient } from '../relay/relay-client'
import { realtimeChannel, type RealtimeChannel, type RealtimeChannelDeps } from './realtime-channel'
import type { RealtimeChannelOptions, RealtimeSendResponse } from './realtime-types'

export type RealtimeClientDeps = Omit<RealtimeChannelDeps, 'liveTopic' | 'relay'> & {
  relay: RealtimeChannelDeps['relay'] & Pick<RelayClient, 'renew'>
  /** Whether the access token names another sign-in session than the socket's ticket, or none where it named one. */
  ticketOutdated: () => Promise<boolean>
}

/**
 * The channels of one page or process, as supabase-js keeps them: `channel` makes one, `removeChannel` unsubscribes
 * and forgets it. All of them share the relay socket of the client they were made with.
 */
export const realtimeClient = (deps: RealtimeClientDeps) => {
  // Each channel, with how to join it again for a new access token.
  const channels = new Map<RealtimeChannel, () => void>()
  let topics = 0
  const liveTopic = () => `live:realtime-${++topics}`

  const removeChannel = async (channel: RealtimeChannel): Promise<RealtimeSendResponse> => {
    channels.delete(channel)
    return channel.unsubscribe()
  }

  return {
    /** A new channel on `topic`, to add listeners to and then `subscribe`, or the one the client has on it, as realtime-js gives it. */
    channel: (topic: string, options: RealtimeChannelOptions = { config: {} }) => {
      const exists = [...channels.keys()].find((channel) => channel.topic === `realtime:${topic}`)
      if (exists) return exists
      const { channel, refresh } = realtimeChannel(topic, options, { ...deps, liveTopic })
      channels.set(channel, refresh)
      return channel
    },
    getChannels: () => [...channels.keys()],
    removeChannel,
    removeAllChannels: () => Promise.all([...channels.keys()].map(removeChannel)),
    /**
     * Joins every subscribed channel again with the access token `accessToken` gives now, as realtime-js's `setAuth`:
     * call it when supabase-js signs in, out or refreshes its session, so private topics and tables follow what the
     * new token may read. Once someone signed in or out, the socket connects again with a ticket of the new session.
     */
    setAuth: async () => {
      if (await deps.ticketOutdated()) return deps.relay.renew()
      for (const refresh of channels.values()) refresh()
    },
  }
}

export type RealtimeClient = ReturnType<typeof realtimeClient>
