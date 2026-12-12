import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeRelay } from '../relay/testing/fake-relay'
import { createRealtimeClient } from './create-realtime-client'

// An access token naming the sign-in session `session`; the signature is the app's business.
const accessToken = (session: string) => `h.${btoa(JSON.stringify({ session_id: session })).replace(/=+$/, '')}.s`

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('createRealtimeClient', () => {
  it("joins a topic with the joinKey of the ticket the socket took, not of one that answered late after a sign-out", async () => {
    const relay = fakeRelay()
    let token: string | null = accessToken('s1')
    // The ticket answers, in the order they were asked for; each waits for the test to answer it.
    const tickets: ((body: Record<string, unknown>) => void)[] = []
    const joins: unknown[] = []
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/relay/ticket')) return new Promise<Response>((resolve) => tickets.push((body) => resolve(json(body))))
      if (url.endsWith('/realtime/v1/relay/join')) {
        joins.push(JSON.parse(String(init?.body)))
        return json({ broadcast: { channel: 'sb:room', read: true, write: true }, presence: { channel: 'sb:room', read: true, write: true } })
      }
      throw new Error(`Not implemented: ${url}`)
    })
    const realtime = createRealtimeClient({ url: 'https://app.test/api/sb', key: 'sb_publishable_x', accessToken: async () => token, fetch, webSocket: (url) => Object.assign(relay.open(url), { binaryType: 'blob' as const }) })
    realtime.channel('room').on('broadcast', { event: 'hi' }, () => {}).subscribe()
    await vi.advanceTimersByTimeAsync(0)
    // The person signs out while the ticket of their session is asked for.
    token = null
    await realtime.setAuth()
    await vi.advanceTimersByTimeAsync(0)
    expect(tickets).toHaveLength(2)
    tickets[1]!({ ticket: 'visitor', url: 'wss://relay.test/socket', channels: [], joinKey: 'visitor-key' })
    await vi.advanceTimersByTimeAsync(0)
    tickets[0]!({ ticket: 'person', url: 'wss://relay.test/socket', channels: [] })
    await vi.advanceTimersByTimeAsync(0)
    expect(relay.sockets.map((socket) => new URL(socket.url).searchParams.get('ticket'))).toEqual(['visitor'])
    relay.latest().opened()
    await vi.advanceTimersByTimeAsync(0)
    expect(joins).toEqual([{ topic: 'room', private: false, joinKey: 'visitor-key' }])
  })
})
