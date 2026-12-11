import { realtimeChannel, type RealtimeChannel, type RealtimeChannelDeps } from './realtime-channel'
import type { RealtimeChannelOptions, RealtimeSendResponse } from './realtime-types'

export type RealtimeClientDeps = Omit<RealtimeChannelDeps, 'liveTopic'>

/**
 * The channels of one page or process, as supabase-js keeps them: `channel` makes one, `removeChannel` unsubscribes
 * and forgets it. All of them share the relay socket of the client they were made with.
 */
export const realtimeClient = (deps: RealtimeClientDeps) => {
  const channels = new Set<RealtimeChannel>()
  let topics = 0
  const liveTopic = () => `live:realtime-${++topics}`

  const removeChannel = async (channel: RealtimeChannel): Promise<RealtimeSendResponse> => {
    channels.delete(channel)
    return channel.unsubscribe()
  }

  return {
    /** A new channel on `topic`, to add listeners to and then `subscribe`. */
    channel: (topic: string, options: RealtimeChannelOptions = { config: {} }) => {
      const channel = realtimeChannel(topic, options, { ...deps, liveTopic })
      channels.add(channel)
      return channel
    },
    getChannels: () => [...channels],
    removeChannel,
    removeAllChannels: () => Promise.all([...channels].map(removeChannel)),
  }
}

export type RealtimeClient = ReturnType<typeof realtimeClient>
