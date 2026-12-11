import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { peopleEvents } from '@protobase/schema/internal'
import type { Frame } from '../relay/phoenix-frame'
import { relayClient } from '../relay/relay-client'
import { fakeRelay } from '../relay/testing/fake-relay'
import { realtimeClient } from './realtime-client'
import type { RealtimeSubscribeStatus } from './realtime-types'
import type { LiveRead } from './supabase-rest'

const columns = { key: ['id'], columns: { id: 'int8', title: 'text', done: 'bool' } }
const unavailable = { table: 'public.docs', policy: 'members', class: 'B' as const, reason: 'its policy "members" reads other rows with EXISTS (...)', hint: 'Compare the row with a claim of the access token.' }

const setup = (channels: string[] = ['people']) => {
  const relay = fakeRelay()
  const ticket = vi.fn(async () => ({ ticket: 't', url: 'wss://relay.test/socket', channels }))
  const socket = relayClient({ ticket, socket: relay.open, events: relay.open, retryDelay: () => 1000, final: () => false })
  let reads = 0
  // `docs` gives no token: its rows are read again instead, from `docRows`.
  const live = vi.fn(async (table: string, params: readonly [string, string][]): Promise<LiveRead> => (table === 'docs' ? { unavailable, columns } : { token: `${table}:${params.map((param) => param.join('=')).join('&')}:${++reads}`, columns }))
  const docRows: Record<string, unknown>[][] = []
  const rows = vi.fn(async () => docRows.shift() ?? [])
  const warn = vi.fn()
  const realtime = realtimeClient({ relay: socket, rest: { live, rows }, warn, now: () => new Date('2026-12-01T10:00:00.000Z'), timeoutMs: 10_000, pollMs: 1000 })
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
  return { relay, realtime, live, rows, docRows, warn, statuses, onStatus, open, answer, joins, send }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('realtime channels', () => {
  it("follows a listener's table and filter as a live query, and hands on its changes as realtime-js payloads", async () => {
    const { realtime, live, statuses, onStatus, open, joins, send } = setup()
    const heard = vi.fn()
    realtime.channel('todos').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'todos', filter: 'done=eq.false' }, heard).subscribe(onStatus)
    await open()
    expect(live).toHaveBeenCalledWith('todos', [['done', 'eq.false']])
    expect(joins('live:realtime-1')).toEqual([{ live: 'todos:done=eq.false:1' }])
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

  it('reads a table that gives no token again instead, says why, and hears its rows that came, changed and went', async () => {
    const { realtime, docRows, rows, warn, statuses, onStatus, open } = setup()
    docRows.push([{ id: 1, title: 'a' }, { id: 2, title: 'b' }], [{ id: 1, title: 'a2' }, { id: 3, title: 'c' }])
    const heard = vi.fn()
    realtime.channel('docs').on('postgres_changes', { event: '*', table: 'docs', filter: 'title=like.a*' }, heard).subscribe(onStatus)
    await open()
    expect(warn).toHaveBeenCalledWith(unavailable)
    expect(rows).toHaveBeenCalledWith('docs', [['title', 'like.a*']], 1001)
    expect(statuses).toEqual([['SUBSCRIBED']])
    await vi.advanceTimersByTimeAsync(1000)
    const at = '2026-12-01T10:00:00.000Z'
    expect(heard.mock.calls.map(([payload]) => payload)).toEqual([
      { schema: 'public', table: 'docs', commit_timestamp: at, eventType: 'UPDATE', new: { id: 1, title: 'a2' }, old: { id: 1, title: 'a' }, errors: null },
      { schema: 'public', table: 'docs', commit_timestamp: at, eventType: 'INSERT', new: { id: 3, title: 'c' }, old: {}, errors: null },
      { schema: 'public', table: 'docs', commit_timestamp: at, eventType: 'DELETE', new: {}, old: { id: 2, title: 'b' }, errors: null },
    ])
  })

  it('reports CHANNEL_ERROR for a listener without one table, for broadcast and presence, and for a live query the relay refuses', async () => {
    const tables = setup()
    tables.realtime.channel('all').on('postgres_changes', { event: '*', schema: 'public' }, () => {}).subscribe(tables.onStatus)
    expect(tables.statuses).toEqual([['CHANNEL_ERROR', expect.stringContaining('follows one table of the public schema')]])

    const presence = setup()
    presence.realtime.channel('room').on('presence', { event: 'sync' }, () => {}).subscribe(presence.onStatus)
    expect(presence.statuses).toEqual([['CHANNEL_ERROR', expect.stringContaining('broadcast and presence are not supported yet')]])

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

  it('leaves its live queries and reports CLOSED once removed', async () => {
    const { relay, realtime, statuses, onStatus, open } = setup()
    const channel = realtime.channel('todos').on('postgres_changes', { event: '*', table: 'todos' }, () => {}).subscribe(onStatus)
    await open()
    expect(realtime.getChannels()).toEqual([channel])
    expect(await realtime.removeChannel(channel)).toBe('ok')
    expect(relay.latest().sent.some((frame) => frame.topic === 'live:realtime-1' && frame.event === 'phx_leave')).toBe(true)
    expect(statuses).toEqual([['SUBSCRIBED'], ['CLOSED']])
    expect(realtime.getChannels()).toEqual([])
    expect(() => channel.subscribe()).toThrow('tried to subscribe multiple times')
  })
})
