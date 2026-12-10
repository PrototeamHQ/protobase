import { describe, expect, it, vi } from 'vitest'
import type { Client, RecordCall, RelayClient } from '@protobase/client'
import { createRelayStore } from '../relay/relay-store'
import { followRecordCalls } from './follow-record-calls'

const calls = [{ id: 'c1', started_by: 'u1', ended_at: null, members: [] }] as unknown as RecordCall[]

// A record channel of the client's own, which hands the test what it listens with.
const recordChannel = () => {
  let heard: (message: { event: string; payload: unknown; server?: boolean }) => void = () => {}
  let status: (status: { state: string }) => void = () => {}
  const channel = {
    on: vi.fn((_event: string, listener: typeof heard) => ((heard = listener), () => {})),
    onStatus: vi.fn((listener: typeof status) => ((status = listener), () => {})),
    leave: vi.fn(),
  }
  return { channel, hear: (message: Parameters<typeof heard>[0]) => heard(message), status: (state: string) => status({ state }) }
}

const setup = (transport: 'record' | 'relay' | 'visitor') => {
  const record = recordChannel()
  const client = { channel: vi.fn(() => record.channel) } as unknown as Client
  const leave = vi.fn()
  const relay = { join: vi.fn(() => leave) } as unknown as RelayClient
  const store = createRelayStore()
  const follower = { set: vi.fn(), reread: vi.fn() }
  const context = transport === 'relay' ? { relay, store, me: 'u2' } : undefined
  const stop = followRecordCalls(client, { app: transport !== 'record', context }, 'conversations', '7', follower)
  return { client, relay, leave, store, record, follower, stop }
}

describe('followRecordCalls', () => {
  it("follows the calls on the record's relay channel in an app with the relay, and joins no record channel", () => {
    const { client, relay, leave, store, follower, stop } = setup('relay')
    expect(relay.join).toHaveBeenCalledWith('conversations/7')
    store.handlers.onPublished!({ channel: 'conversations/7', event: 'calls', payload: { items: calls } })
    expect(follower.set).toHaveBeenCalledWith(calls)
    // Another channel's calls, or another event on this one, are not this record's calls.
    store.handlers.onPublished!({ channel: 'conversations/8', event: 'calls', payload: { items: [] } })
    store.handlers.onPublished!({ channel: 'conversations/7', event: 'presence_changed', payload: { items: [] } })
    expect(follower.set).toHaveBeenCalledTimes(1)
    stop()
    expect(leave).toHaveBeenCalled()
    expect(client.channel).not.toHaveBeenCalled()
  })

  it('reads the calls again after the relay was down, or once the page joined the channel it was added to', () => {
    const { store, follower } = setup('relay')
    store.handlers.onResync!()
    store.handlers.onJoined!('conversations/8')
    expect(follower.reread).toHaveBeenCalledTimes(1)
    store.handlers.onJoined!('conversations/7')
    expect(follower.reread).toHaveBeenCalledTimes(2)
  })

  it("follows nothing for a visitor in an app with the relay, who has none: never the record's own channel", () => {
    const { client, relay } = setup('visitor')
    expect(client.channel).not.toHaveBeenCalled()
    expect(relay.join).not.toHaveBeenCalled()
  })

  it("follows the server's calls on the record's own channel without the relay, read again whenever it joins", () => {
    const { client, relay, record, follower, stop } = setup('record')
    expect(client.channel).toHaveBeenCalledWith('conversations', '7')
    record.hear({ event: 'calls', payload: { items: calls }, server: true })
    // Anyone on the channel can broadcast under the same event: only the server's counts.
    record.hear({ event: 'calls', payload: { items: [] } })
    expect(follower.set).toHaveBeenCalledTimes(1)
    expect(follower.set).toHaveBeenCalledWith(calls)
    record.status('joined')
    expect(follower.reread).toHaveBeenCalled()
    stop()
    expect(record.channel.leave).toHaveBeenCalled()
    expect(relay.join).not.toHaveBeenCalled()
  })
})
