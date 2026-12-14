import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { peopleEvents } from '@protobase/schema/internal'
import type { Frame } from '../relay/phoenix-frame'
import { relayClient } from '../relay/relay-client'
import { NetworkError } from '../network-error'
import { fakeRelay } from '../relay/testing/fake-relay'
import { realtimeClient } from './realtime-client'
import type { RealtimeSubscribeStatus } from './realtime-types'
import { JoinRefused, type TopicJoin } from './supabase-realtime-api'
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
  const docRows: (Record<string, unknown>[] | Error)[] = []
  const rows = vi.fn(async () => {
    const next = docRows.shift() ?? []
    if (next instanceof Error) throw next
    return next
  })
  const warn = vi.fn()
  // The app's join: a public topic on one channel; `secret` private, its presence apart, refused to whoever `refuse` says.
  const access = { refuse: false, presenceOnly: false, broadcastOnly: false }
  const join = vi.fn(async (topic: string, isPrivate: boolean, _joinKey: string | undefined): Promise<TopicJoin> => {
    if (!isPrivate) return { broadcast: { channel: `sb:${topic}`, read: true, write: true }, presence: { channel: `sb:${topic}`, read: true, write: true } }
    if (access.refuse) throw new JoinRefused(`Unauthorized: You do not have permissions to read from this Channel topic: ${topic}`)
    const broadcast = access.presenceOnly ? { channel: null, read: false, write: false } : { channel: `sb-private:${topic}`, read: true, write: true }
    const presence = access.broadcastOnly ? { channel: null, read: false, write: false } : { channel: `sb-presence:${topic}`, read: true, write: false }
    return { broadcast, presence }
  })
  const broadcast = vi.fn(async () => true)
  // Whether the access token names another sign-in session than the socket's ticket.
  const ticketOutdated = vi.fn(async () => false)
  const realtime = realtimeClient({ relay: socket, rest: { live, rows }, api: { join, broadcast }, joinKey: () => 'key-1', ticketOutdated, warn, now: () => new Date('2026-12-01T10:00:00.000Z'), timeoutMs: 10_000, pollMs: 1000 })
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
  // The relay's answer to the last frame sent on `topic`.
  const reply = async (topic: string, status: 'ok' | 'error', reason?: string) => {
    relay.latest().reply(relay.latest().sent.filter((frame) => frame.topic === topic).at(-1)!, status, reason)
    await vi.advanceTimersByTimeAsync(0)
  }
  return { relay, realtime, live, rows, docRows, warn, statuses, onStatus, open, answer, joins, send, reply, join, broadcast, access, ticket, ticketOutdated }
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
    expect(rows).toHaveBeenCalledWith('docs', [['title', 'like.a*']], 1000)
    expect(statuses).toEqual([['SUBSCRIBED']])
    await vi.advanceTimersByTimeAsync(1000)
    const at = '2026-12-01T10:00:00.000Z'
    expect(heard.mock.calls.map(([payload]) => payload)).toEqual([
      { schema: 'public', table: 'docs', commit_timestamp: at, eventType: 'UPDATE', new: { id: 1, title: 'a2' }, old: { id: 1, title: 'a' }, errors: null },
      { schema: 'public', table: 'docs', commit_timestamp: at, eventType: 'INSERT', new: { id: 3, title: 'c' }, old: {}, errors: null },
      { schema: 'public', table: 'docs', commit_timestamp: at, eventType: 'DELETE', new: {}, old: { id: 2, title: 'b' }, errors: null },
    ])
  })

  it('reports SUBSCRIBED again once a polled table is read after a read failed, and once the socket is back', async () => {
    const { relay, realtime, docRows, statuses, onStatus, open } = setup()
    docRows.push(new NetworkError(), [{ id: 1, title: 'a' }])
    realtime.channel('docs').on('postgres_changes', { event: '*', table: 'docs' }, () => {}).subscribe(onStatus)
    await open()
    expect(statuses).toEqual([['CHANNEL_ERROR', 'The server could not be reached']])
    await vi.advanceTimersByTimeAsync(1000)
    expect(statuses.at(-1)).toEqual(['SUBSCRIBED'])
    relay.latest().drop()
    await vi.advanceTimersByTimeAsync(1000)
    await open()
    expect(statuses.slice(2)).toEqual([['CHANNEL_ERROR', 'the connection to the relay dropped'], ['SUBSCRIBED']])
  })

  it('hands on no more of a batch once a listener unsubscribed the channel', async () => {
    const { realtime, open, send } = setup()
    const channel = realtime.channel('todos')
    const heard = vi.fn(() => void channel.unsubscribe())
    channel.on('postgres_changes', { event: '*', table: 'todos' }, heard).subscribe()
    await open()
    send('live:realtime-1', 'change', {
      id: 'r1',
      cursor: 'c1',
      changes: [
        { resource: 'todos', operation: 'insert', key: { id: '3' }, new: { title: 'milk', done: 'f' }, subscriptions: [{ id: 0, effect: 'enter' }] },
        { resource: 'todos', operation: 'insert', key: { id: '4' }, new: { title: 'eggs', done: 'f' }, subscriptions: [{ id: 0, effect: 'enter' }] },
      ],
    })
    expect(heard).toHaveBeenCalledTimes(1)
  })

  it('reports CHANNEL_ERROR for a listener without one table, and for a live query the relay refuses', async () => {
    const tables = setup()
    tables.realtime.channel('all').on('postgres_changes', { event: '*', schema: 'public' }, () => {}).subscribe(tables.onStatus)
    expect(tables.statuses).toEqual([['CHANNEL_ERROR', expect.stringContaining('follows one table of the public schema')]])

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
    expect(realtime.channel('todos')).toBe(channel)
    expect(await realtime.removeChannel(channel)).toBe('ok')
    expect(relay.latest().sent.some((frame) => frame.topic === 'live:realtime-1' && frame.event === 'phx_leave')).toBe(true)
    expect(statuses).toEqual([['SUBSCRIBED'], ['CLOSED']])
    expect(realtime.getChannels()).toEqual([])
    expect(() => channel.subscribe()).toThrow('tried to subscribe multiple times')
    expect(realtime.channel('todos')).not.toBe(channel)
  })

  it("joins a topic through the app, hears others', the app's and the database's broadcasts, and sends its own, with self and ack", async () => {
    const { realtime, join, statuses, onStatus, open, joins, send, reply, relay } = setup()
    const heard = vi.fn()
    const channel = realtime
      .channel('room', { config: { broadcast: { self: true, ack: true } } })
      .on('broadcast', { event: 'cursor' }, heard)
      .subscribe(onStatus)
    await open()
    expect(join).toHaveBeenCalledWith('room', false, 'key-1')
    expect(joins('sb:room')).toEqual([{}])
    expect(statuses).toEqual([['SUBSCRIBED']])
    send('sb:room', 'client_event', { from: { connection: 'Zk3' }, channel: 'sb:room', at: 1, event: 'cursor', payload: { x: 1 } })
    send('sb:room', 'cursor', { x: 2, id: 'db-1' })
    send('sb:room', 'other', { x: 3 })
    const sent = channel.send({ type: 'broadcast', event: 'cursor', payload: { x: 4 } })
    await vi.advanceTimersByTimeAsync(0)
    expect(relay.latest().sent.at(-1)).toMatchObject({ topic: 'sb:room', event: 'cursor', payload: { x: 4 } })
    await reply('sb:room', 'ok')
    expect(await sent).toBe('ok')
    expect(heard.mock.calls.map(([payload]) => payload)).toEqual([
      { type: 'broadcast', event: 'cursor', payload: { x: 1 } },
      { type: 'broadcast', event: 'cursor', payload: { x: 2, id: 'db-1' } },
      { type: 'broadcast', event: 'cursor', payload: { x: 4 } },
    ])
    const refused = channel.send({ type: 'broadcast', event: 'cursor', payload: {} })
    await vi.advanceTimersByTimeAsync(0)
    await reply('sb:room', 'error', 'rate_limited')
    expect(await refused).toBe('error')
  })

  it('sends a broadcast through the app before the channel joined, and answers at once without ack', async () => {
    const { realtime, broadcast, open, relay } = setup()
    const channel = realtime.channel('room')
    expect(await channel.send({ type: 'broadcast', event: 'hi', payload: { n: 1 } })).toBe('ok')
    expect(broadcast).toHaveBeenCalledWith({ topic: 'room', event: 'hi', payload: { n: 1 }, private: false })
    channel.subscribe()
    await open()
    expect(await channel.send({ type: 'broadcast', event: 'hi', payload: { n: 2 } })).toBe('ok')
    expect(relay.latest().sent.at(-1)).toMatchObject({ topic: 'sb:room', event: 'hi', payload: { n: 2 } })
    expect(broadcast).toHaveBeenCalledTimes(1)
  })

  it('tracks its presence under its key, keeps the state, and tells the presence listeners', async () => {
    const { realtime, open, joins, send, reply, relay } = setup()
    const events: unknown[] = []
    const channel = realtime
      .channel('room', { config: { presence: { key: 'ann' } } })
      .on('presence', { event: 'sync' }, () => events.push('sync'))
      .on('presence', { event: 'join' }, ({ key, newPresences }) => events.push(['join', key, newPresences]))
      .on('presence', { event: 'leave' }, ({ key }) => events.push(['leave', key]))
      .subscribe()
    await open()
    expect(joins('sb:room')).toEqual([{ presence: { key: 'ann' } }])
    const tracked = channel.track({ name: 'Ann' })
    await vi.advanceTimersByTimeAsync(0)
    expect(relay.latest().sent.at(-1)).toMatchObject({ topic: 'sb:room', event: 'presence_track', payload: { name: 'Ann' } })
    await reply('sb:room', 'ok')
    expect(await tracked).toBe('ok')
    send('sb:room', 'presence_state', { ann: { metas: [{ phx_ref: 'a1', name: 'Ann' }] } })
    send('sb:room', 'presence_diff', { joins: { bob: { metas: [{ phx_ref: 'b1', name: 'Bob' }] } }, leaves: { ann: { metas: [{ phx_ref: 'a1', name: 'Ann' }] } } })
    expect(channel.presenceState()).toEqual({ bob: [{ presence_ref: 'b1', name: 'Bob' }] })
    expect(events).toEqual([['join', 'ann', [{ presence_ref: 'a1', name: 'Ann' }]], 'sync', ['join', 'bob', [{ presence_ref: 'b1', name: 'Bob' }]], ['leave', 'ann'], 'sync'])
    const untracked = channel.untrack()
    await vi.advanceTimersByTimeAsync(0)
    expect(relay.latest().sent.at(-1)).toMatchObject({ topic: 'sb:room', event: 'presence_untrack' })
    await reply('sb:room', 'ok')
    expect(await untracked).toBe('ok')
  })

  it('joins a private topic as the app allows, its presence on a channel of its own, and fails with the app’s refusal', async () => {
    const allowed = setup()
    const channel = allowed.realtime.channel('vault', { config: { private: true } }).on('broadcast', { event: '*' }, () => {}).subscribe(allowed.onStatus)
    await allowed.open()
    expect(allowed.joins('sb-private:vault')).toEqual([{}])
    expect(allowed.joins('sb-presence:vault')).toEqual([{}])
    expect(allowed.statuses).toEqual([['SUBSCRIBED']])
    // The app joined its presence to receive only: the relay refuses a track.
    const tracked = channel.track({ name: 'Ann' })
    await vi.advanceTimersByTimeAsync(0)
    await allowed.reply('sb-presence:vault', 'error', 'receive_only')
    expect(await tracked).toBe('error')

    const refused = setup()
    refused.access.refuse = true
    refused.realtime.channel('vault', { config: { private: true } }).subscribe(refused.onStatus)
    await refused.open()
    expect(refused.statuses).toEqual([['CHANNEL_ERROR', 'Unauthorized: You do not have permissions to read from this Channel topic: vault']])
  })

  it('joins its topic again after a reconnect, and with a new access token leaves the part it may no longer read', async () => {
    const { realtime, join, access, relay, statuses, onStatus, open, joins } = setup()
    realtime.channel('vault', { config: { private: true } }).subscribe(onStatus)
    await open()
    relay.latest().drop()
    await vi.advanceTimersByTimeAsync(1000)
    await open()
    expect(joins('sb-private:vault')).toEqual([{}])
    expect(statuses).toEqual([['SUBSCRIBED'], ['CHANNEL_ERROR', 'the connection to the relay dropped'], ['SUBSCRIBED']])
    expect(join).toHaveBeenCalledTimes(2)
    access.presenceOnly = true
    await realtime.setAuth()
    await vi.advanceTimersByTimeAsync(0)
    expect(join).toHaveBeenCalledTimes(3)
    const sent = relay.latest().sent.filter((frame) => frame.topic.endsWith(':vault')).map((frame) => [frame.topic, frame.event])
    expect(sent).toEqual([['sb-private:vault', 'phx_join'], ['sb-presence:vault', 'phx_join'], ['sb-private:vault', 'phx_leave']])
  })

  it('connects again with a fresh ticket once someone signed in or out, and joins its topic and queries on the new socket', async () => {
    const { realtime, relay, join, ticket, ticketOutdated, statuses, onStatus, open, joins } = setup()
    realtime.channel('room').on('postgres_changes', { event: '*', table: 'todos' }, () => {}).on('broadcast', { event: 'hi' }, () => {}).subscribe(onStatus)
    await open()
    ticketOutdated.mockResolvedValue(true)
    await realtime.setAuth()
    await open()
    expect(ticket).toHaveBeenCalledTimes(2)
    expect(relay.sockets).toHaveLength(2)
    expect(relay.sockets[0]!.readyState).toBe(3)
    expect(join).toHaveBeenCalledTimes(2)
    expect(joins('sb:room')).toEqual([{}])
    expect(joins('live:realtime-1')).toEqual([{ live: 'todos::2' }])
    expect(statuses).toEqual([['SUBSCRIBED'], ['SUBSCRIBED']])
  })

  it('tells that everyone left once a new access token may no longer read the presence', async () => {
    const { realtime, access, open, send } = setup()
    const events: unknown[] = []
    const channel = realtime
      .channel('vault', { config: { private: true } })
      .on('presence', { event: 'leave' }, (payload) => events.push(payload))
      .on('presence', { event: 'sync' }, () => events.push('sync'))
      .subscribe()
    await open()
    send('sb-presence:vault', 'presence_state', { ann: { metas: [{ phx_ref: 'a1', name: 'Ann' }] } })
    events.length = 0
    access.broadcastOnly = true
    await realtime.setAuth()
    await vi.advanceTimersByTimeAsync(0)
    expect(events).toEqual([{ event: 'leave', key: 'ann', currentPresences: [], leftPresences: [{ presence_ref: 'a1', name: 'Ann' }] }, 'sync'])
    expect(channel.presenceState()).toEqual({})
  })
})
