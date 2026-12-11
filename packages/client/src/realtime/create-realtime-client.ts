import { createClient, type Client } from '../client'
import { createTransport, type ClientOptions } from '../transport'
import type { Meta } from '../types'
import { readFilteredLiveToken } from './live-token'
import { realtimeClient } from './realtime-client'

export type RealtimeOptions = ClientOptions & {
  /** The client whose relay socket the channels share, such as the page's own; one made with these options otherwise. */
  client?: Client
  /** How long `subscribe` waits for the channel to join before it reports `TIMED_OUT`: 10 seconds, as realtime-js. */
  timeout?: number
}

/**
 * Channels as supabase-js makes them, `channel(topic).on('postgres_changes', ...).subscribe()`, over the app's relay:
 * each listener follows live queries the changes service serves, with the same options as `createClient`.
 */
export const createRealtimeClient = ({ client, timeout = 10_000, ...options }: RealtimeOptions = {}) => {
  const send = createTransport(options)
  const relay = (client ?? createClient(options)).relay
  return realtimeClient({
    relay,
    resources: async () => ((await (await send({ method: 'GET', path: '/meta', system: true, cache: 'no-store' })).json()) as Meta).resources,
    token: (resource, filter) => readFilteredLiveToken(send, resource, filter),
    now: () => new Date(),
    timeoutMs: timeout,
  })
}
