import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { f, resource } from '@protobase/schema'
import { peopleEvents } from '@protobase/schema/internal'
import type { Frame } from '../relay/phoenix-frame'
import { relayClient } from '../relay/relay-client'
import { fakeRelay } from '../relay/testing/fake-relay'
import { realtimeClient } from './realtime-client'
import type { RealtimeSubscribeStatus } from './realtime-types'

const todos = resource('todos').table('todos').fields({ id: f.integer().readOnly(), title: f.text(), done: f.boolean().filterable() }).primaryKey((r) => r.id).live().toModel()

const setup = (channels: string[] = ['people']) => {
  const relay = fakeRelay()
  const ticket = vi.fn(async () => ({ ticket: 't', url: 'wss://relay.test/socket', channels }))
  const socket = relayClient({ ticket, socket: relay.open, events: relay.open, retryDelay: () => 1000, final: () => false })
  let reads = 0
  const token = vi.fn(async (name: string, filter: string | undefined) => `${name}:${filter ?? ''}:${++reads}`)
  const realtime = realtimeClient({ relay: socket, resources: async () => [todos], token, now: () => new Date('2026-12-01T10:00:00.000Z'), timeoutMs: 10_000 })
  const statuses: [RealtimeSubscribeStatus, string?][] = []
  const onStatus = (status: RealtimeSubscribeStatus, error?: Error) => void statuses.push(error ? [status, error.message] : [status])
  const answered = new Set<Frame>()
  // Answers every join not answered yet with ok, but those of the topics `refused` names, with the reason.
  const answer = async (refused: Record<string, string> = {}) => {
    await vi.advanceTimersByTimeAsync(0)
    for (const frame of relay.latest().sent.filter((sent) => sent.event === 'phx_join' && !answered.has(sent))) {
      answered.add(frame)
      relay.latest().reply(frame, refused[frame.topic] ? 'error' : 'ok', refused[frame.topic])
    }
    await vi.advanceTimersByTimeAsync(0)
  }
  const open = async (refused?: Record<string, string>) => {
    await vi.advanceTimersByTimeAsync(0)
    relay.latest().opened()
    await answer(refused)
  }
  const joins = (topic: string) => relay.latest().sent.filter((frame) => frame.topic === topic && frame.event === 'phx_join').map((frame) => frame.payload)
  const send = (topic: string, event: string, payload: Record<string, unknown>) => relay.latest().frame({ joinRef: null, ref: null, topic, event, payload })
  return { relay, realtime, token, statuses, onStatus, open, answer, joins, send }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('realtime channels', () => {
  it("follows a listener's table and filter as a live query, and hands on its changes as realtime-js payloads", async () => {
    const { realtime, token, statuses, onStatus, open, joins, send } = setup()
    const heard = vi.fn()
    realtime.channel('todos').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'todos', filter: 'done=eq.false' }, heard).subscribe(onStatus)
    await open()
    expect(token).toHaveBeenCalledWith('todos', 'done = false')
    expect(joins('live:realtime-1')).toEqual([{ live: 'todos:done = false:1' }])
    expect(statuses).toEqual([['SUBSCRIBED']])
    send('live:realtime-1', 'change', {
      id: 'r1',
      cursor: 'c1',
      changes: [
        { resource: 'todos', operation: 'insert', key: { id: '3' }, new: { title: 'milk', done: 'f' }, subscriptions: [{ id: 0, effect: 'enter' }] },
        { resource: 'todos', operation: 'update', key: { id: '2' }, new: { title: 'eggs', done: 'f' }, subscriptions: [{ id: 0, effect: 'update' }] },
      ],
    })
    expect(heard.mock.calls).toEqual([[{ schema: 'public', table: 'todos', commit_timestamp: '2026-12-01T10:00:00.000Z', eventType: 'INSERT', new: { id: 3, title: 'milk', done: false }, old: {}, errors: null }]])
  })

  it('reports CHANNEL_ERROR for a table that is no live resource, for presence and for a live query the relay refuses', async () => {
    const tables = setup()
    tables.realtime.channel('tags').on('postgres_changes', { event: '*', table: 'tags' }, () => {}).subscribe(tables.onStatus)
    await vi.advanceTimersByTimeAsync(0)
    expect(tables.statuses).toEqual([['CHANNEL_ERROR', expect.stringContaining('[schema: public, table: tags, filters: []]')]])

    const presence = setup()
    presence.realtime.channel('room').on('presence', { event: 'sync' }, () => {}).subscribe(presence.onStatus)
    await vi.advanceTimersByTimeAsync(0)
    expect(presence.statuses).toEqual([['CHANNEL_ERROR', expect.stringContaining('presence is not supported')]])

    const refused = setup()
    refused.realtime.channel('todos').on('postgres_changes', { event: '*', table: 'todos' }, () => {}).subscribe(refused.onStatus)
    await refused.open({ 'live:realtime-1': 'changes_unavailable' })
    expect(refused.statuses).toEqual([['CHANNEL_ERROR', 'changes_unavailable']])
  })

  it('reports TIMED_OUT while the relay does not answer, and SUBSCRIBED once it does', async () => {
    const { realtime, statuses, onStatus, open } = setup()
    realtime.channel('todos').on('postgres_changes', { event: '*', table: 'todos' }, () => {}).subscribe(onStatus, 1000)
    await vi.advanceTimersByTimeAsync(1000)
    expect(statuses).toEqual([['TIMED_OUT']])
    await open()
    expect(statuses).toEqual([['TIMED_OUT'], ['SUBSCRIBED']])
  })

  it('reports a dropped socket, and joins again after the last cursor once it is back', async () => {
    const { relay, realtime, statuses, onStatus, open, joins, send } = setup()
    realtime.channel('todos').on('postgres_changes', { event: '*', table: 'todos' }, () => {}).subscribe(onStatus)
    await open()
    send('live:realtime-1', 'change', { id: 'r1', cursor: 'c1', changes: [] })
    relay.latest().drop()
    await vi.advanceTimersByTimeAsync(1000)
    await open()
    expect(joins('live:realtime-1')).toEqual([{ live: 'todos::2', cursor: 'c1' }])
    expect(statuses).toEqual([['SUBSCRIBED'], ['CHANNEL_ERROR', 'the connection to the relay dropped'], ['SUBSCRIBED']])
  })

  it("joins each live query again with a fresh token when the person's access changed", async () => {
    const { realtime, onStatus, open, joins, send } = setup()
    realtime.channel('todos').on('postgres_changes', { event: '*', table: 'todos' }, () => {}).subscribe(onStatus)
    await open()
    send('people', peopleEvents.refresh, {})
    await vi.advanceTimersByTimeAsync(0)
    expect(joins('live:realtime-1')).toEqual([{ live: 'todos::1' }, { live: 'todos::2' }])
  })

  it('hears and sends broadcasts on the relay channel of the same name', async () => {
    const { relay, realtime, statuses, onStatus, open, send } = setup(['people', 'conversations/7'])
    const heard = vi.fn()
    const channel = realtime.channel('conversations/7').on('broadcast', { event: 'typing' }, heard).subscribe(onStatus)
    await open()
    expect(statuses).toEqual([['SUBSCRIBED']])
    send('conversations/7', 'client_event', { event: 'typing', payload: { typing: true }, from: { user: 'u2', connection: 'c' }, at: 1, channel: 'conversations/7' })
    send('conversations/7', 'client_event', { event: 'ring', payload: {}, from: { user: 'u2', connection: 'c' }, at: 1, channel: 'conversations/7' })
    expect(heard.mock.calls).toEqual([[{ type: 'broadcast', event: 'typing', payload: { typing: true } }]])

    const sent = channel.send({ type: 'broadcast', event: 'typing', payload: { typing: false } })
    const frame = relay.latest().sent.at(-1)!
    expect(frame).toMatchObject({ topic: 'conversations/7', event: 'typing', payload: { typing: false } })
    relay.latest().reply(frame, 'error', 'rate_limited')
    expect(await sent).toBe('error')
    expect(await channel.track({ online: true })).toBe('error')
  })

  it('leaves its live queries and reports CLOSED once removed', async () => {
    const { relay, realtime, statuses, onStatus, open } = setup()
    const channel = realtime.channel('todos').on('postgres_changes', { event: '*', table: 'todos' }, () => {}).subscribe(onStatus)
    await open()
    expect(realtime.getChannels()).toEqual([channel])
    expect(await realtime.removeChannel(channel)).toBe('ok')
    expect(relay.latest().sent.at(-1)).toMatchObject({ topic: 'live:realtime-1', event: 'phx_leave' })
    expect(statuses).toEqual([['SUBSCRIBED'], ['CLOSED']])
    expect(realtime.getChannels()).toEqual([])
    expect(() => channel.subscribe()).toThrow('tried to subscribe multiple times')
  })
})
