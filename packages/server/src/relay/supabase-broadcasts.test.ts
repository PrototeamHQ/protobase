import { describe, expect, it, vi } from 'vitest'
import { RelayRefusal, type RelayCommand } from './relay-commands'
import { relayBroadcasts } from './supabase-broadcasts'

describe('relayBroadcasts', () => {
  it("sends each broadcast with a JSON payload to its topic's relay channel, public or private, and a binary one nowhere", async () => {
    const sent: RelayCommand[] = []
    const send = vi.fn(async (command: RelayCommand) => (sent.push(command), 1))
    await relayBroadcasts(send)([
      { topic: 'realtime:room:1', event: 'cursor', payload: { x: 1 }, private: false },
      { topic: 'realtime:room:1', event: 'cursor', payload: { x: 2 }, private: true },
      { topic: 'realtime:room:1', event: 'file', payload: new ArrayBuffer(2), private: false },
    ])
    expect(sent.map(({ id: _, ...command }: any) => command)).toEqual([
      { kind: 'publish', channel: 'sb:room:1', event: 'cursor', payload: { x: 1 } },
      { kind: 'publish', channel: 'sb-private:room:1', event: 'cursor', payload: { x: 2 } },
    ])
  })

  it('gives the broadcasts the relay refused after sending the others, and fails on a relay that is down', async () => {
    const sent: string[] = []
    const send = async (command: RelayCommand) => {
      if (command.kind === 'publish' && command.event === 'presence') throw new RelayRefusal(400, 'reserved event')
      if (command.kind === 'publish') sent.push(command.event)
      return 1
    }
    const reserved = { topic: 'realtime:a', event: 'presence', payload: {}, private: false }
    expect(await relayBroadcasts(send)([reserved, { topic: 'realtime:a', event: 'x', payload: {}, private: false }])).toEqual([reserved])
    expect(sent).toEqual(['x'])
    await expect(relayBroadcasts(async () => Promise.reject(new Error('down')))([{ topic: 'realtime:a', event: 'x', payload: {}, private: false }])).rejects.toThrow('down')
  })
})
