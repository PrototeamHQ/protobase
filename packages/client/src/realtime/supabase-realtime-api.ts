import { reportingNoAnswer } from '../network-error'

/** One part of a topic the app joined the socket to: its relay channel, `null` when not joined, and what the caller may do there. */
export type TopicPart = { channel: string | null; read: boolean; write: boolean }

/** What `/api/sb/realtime/v1/relay/join` answered: the topic's broadcasts and its presence, on one channel or two. */
export type TopicJoin = { broadcast: TopicPart; presence: TopicPart }

/** The app refused a topic's join, with its message, such as Supabase's for a private topic the caller may not read. */
export class JoinRefused extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'JoinRefused'
  }
}

export type SupabaseRealtimeApiOptions = {
  /** The app's supabase-js URL, `<origin>/api/sb`. */
  url: string
  /** The app's publishable key. */
  key: string
  /** The signed-in person's access token, or undefined while nobody is. */
  accessToken?: () => Promise<string | undefined>
  fetch?: typeof fetch
}

/** The realtime endpoints of `/api/sb/realtime/v1` the channels call, with the key and access token as supabase-js sends them. */
export const supabaseRealtimeApi = ({ url, key, accessToken, fetch: fetcher = (input, init) => fetch(input, init) }: SupabaseRealtimeApiOptions) => {
  const send = reportingNoAnswer(fetcher)
  const post = async (path: string, body: Record<string, unknown>) => {
    const token = await accessToken?.()
    return send(`${url.replace(/\/+$/, '')}/realtime/v1${path}`, {
      method: 'POST',
      headers: { apikey: key, authorization: `Bearer ${token ?? key}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  }
  return {
    /**
     * Adds the relay socket to the channels of `topic`, the socket a visitor's ticket answer proves with `joinKey`;
     * rejects with `JoinRefused` when the app refuses it.
     */
    join: async (topic: string, isPrivate: boolean, joinKey: string | undefined): Promise<TopicJoin> => {
      const response = await post('/relay/join', { topic, private: isPrivate, ...(joinKey !== undefined && { joinKey }) })
      if (response.ok) return (await response.json()) as TopicJoin
      const body = (await response.json().catch(() => ({}))) as { detail?: unknown }
      throw new JoinRefused(typeof body.detail === 'string' ? body.detail : `The join of ${topic} answered ${response.status}`)
    },
    /** Sends a broadcast without a joined channel, as realtime-js does before `subscribe`; whether the app took it. */
    broadcast: async (message: { topic: string; event: string; payload: Record<string, unknown>; private: boolean }) => (await post('/api/broadcast', { messages: [message] })).ok,
  }
}

export type SupabaseRealtimeApi = ReturnType<typeof supabaseRealtimeApi>
