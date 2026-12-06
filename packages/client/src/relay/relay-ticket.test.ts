import { describe, expect, it } from 'vitest'
import { ApiError } from '../problem'
import { RelayAddressError, relaySocketAddress, ticketRefused } from './relay-ticket'

const problem = (status: number) => new ApiError({ type: 'about:blank', title: 'x', status })

describe('ticketRefused', () => {
  it('ends on a client error, such as an ended session or no relay, and tries again on the rest', () => {
    expect([401, 403, 404].map((status) => ticketRefused(problem(status)))).toEqual([true, true, true])
    expect([408, 429, 500, 503].map((status) => ticketRefused(problem(status)))).toEqual([false, false, false, false])
    expect(ticketRefused(new TypeError('Failed to fetch'))).toBe(false)
  })

  it('ends on a socket path the client cannot place, which no later ticket changes', () => {
    expect(ticketRefused(new RelayAddressError('x'))).toBe(true)
  })
})

describe('relaySocketAddress', () => {
  it("puts a path on the API's own address, the page's for a relative one, as a WebSocket URL", () => {
    expect(relaySocketAddress('/api/realtime/socket', 'https://chat.example.com/api/v1')).toBe('wss://chat.example.com/api/realtime/socket')
    expect(relaySocketAddress('/api/realtime/socket', 'http://localhost:5173/api/v1')).toBe('ws://localhost:5173/api/realtime/socket')
  })

  it('puts a path on socketOrigin when given, as a view that forwards the API but not its sockets needs', () => {
    expect(relaySocketAddress('/api/realtime/socket', 'pbws://chat.example.com/api/v1', 'https://chat.example.com')).toBe('wss://chat.example.com/api/realtime/socket')
    expect(relaySocketAddress('/api/realtime/socket', undefined, 'http://localhost:5173')).toBe('ws://localhost:5173/api/realtime/socket')
    expect(relaySocketAddress('wss://relay.example.com/socket', 'pbws://chat.example.com/api/v1', 'https://chat.example.com')).toBe('wss://relay.example.com/socket')
  })

  it('keeps a URL, as a WebSocket URL', () => {
    expect(relaySocketAddress('wss://relay.example.com/socket', '/api/v1')).toBe('wss://relay.example.com/socket')
    expect(relaySocketAddress('https://relay.example.com/socket')).toBe('wss://relay.example.com/socket')
  })

  it('names the fix for a path when neither the API nor a page gives it an address', () => {
    expect(() => relaySocketAddress('/api/realtime/socket')).toThrow(RelayAddressError)
    expect(() => relaySocketAddress('/api/realtime/socket')).toThrow("set createClient's baseUrl to the API's full address")
  })
})
