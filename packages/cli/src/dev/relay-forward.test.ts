import { describe, expect, it } from 'vitest'
import { isRelaySocketRequest, relayPath } from './relay-forward'

describe('isRelaySocketRequest', () => {
  it("takes the relay's socket, its server-sent events and their frames", () => {
    for (const url of ['/api/realtime/socket/websocket?vsn=2.0.0&ticket=t', '/api/realtime/socket/sse?vsn=2.0.0&ticket=t', '/api/realtime/socket/sse/c1']) expect(isRelaySocketRequest(url)).toBe(true)
  })

  it("leaves the relay's commands and the rest of the API alone", () => {
    for (const url of ['/api/realtime/apps/chat/publish', '/api/realtime/health', '/api/realtime/socketx', '/api/sb/realtime/v1/websocket', '/api/v1/orders']) expect(isRelaySocketRequest(url)).toBe(false)
  })
})

describe('relayPath', () => {
  it('drops the prefix, keeping the query', () => {
    expect(relayPath('/api/realtime/socket/websocket?vsn=2.0.0&ticket=t')).toBe('/socket/websocket?vsn=2.0.0&ticket=t')
  })
})
