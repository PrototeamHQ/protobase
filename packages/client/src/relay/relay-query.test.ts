import { describe, expect, it, vi } from 'vitest'
import { peopleEvents } from '@protobase/schema/internal'
import { peopleTopic } from './relay-client'
import type { RelayHandlers, RelayStatus } from './relay-types'
import { RelayRefusal } from './relay-types'
import { queryRowChanges, relayQuery } from './relay-query'

const fakeRelay = (status: RelayStatus) => {
  let handlers: RelayHandlers = {}
  const relay = {
    follow: vi.fn((given: RelayHandlers) => {
      handlers = given
      return () => {}
    }),
    status: () => status,
    joinLive: vi.fn(async () => {}),
    leaveLive: vi.fn(),
  }
  return { relay, hear: () => handlers }
}

describe('queryRowChanges', () => {
  it('gives each change once with its effect, its values unless it left, and skips one with no subscription', () => {
    expect(queryRowChanges([
      { key: { id: '1' }, new: { id: '1', body: 'a' }, subscriptions: [{ effect: 'enter' }] },
      { new: { id: '2' }, subscriptions: [{ effect: 'update' }] },
      { key: { id: '3' }, new: { id: '3' }, subscriptions: [{ effect: 'leave' }] },
      { key: { id: '4' } },
    ])).toEqual([
      { key: { id: '1' }, values: { id: '1', body: 'a' }, effect: 'enter' },
      { key: {}, values: { id: '2' }, effect: 'update' },
      { key: { id: '3' }, effect: 'leave' },
    ])
  })
})

describe('relayQuery', () => {
  it("joins the query's own topic with its token and tells each entry's rows", () => {
    const { relay, hear } = fakeRelay('open')
    const onRows = vi.fn()
    relayQuery({ relay, topic: 'q1', token: 't', onRows, onStale: vi.fn() })
    expect(relay.joinLive).toHaveBeenCalledWith('live:q1', { live: 't' })
    hear().onLive!({ topic: 'live:q1', event: 'change', payload: { cursor: 'c', changes: [{ key: { id: '1' }, new: { id: '1' }, subscriptions: [{ id: 0, effect: 'enter' }] }] } })
    hear().onLive!({ topic: 'live:other', event: 'change', payload: { cursor: 'c', changes: [] } })
    expect(onRows).toHaveBeenCalledTimes(1)
    expect(onRows).toHaveBeenCalledWith([{ key: { id: '1' }, values: { id: '1' }, effect: 'enter' }])
  })

  it('joins once the socket opens, and says the read is stale once when the topic ends or the socket comes back', () => {
    const { relay, hear } = fakeRelay('connecting')
    const onStale = vi.fn()
    relayQuery({ relay, topic: 'q1', token: 't', onRows: vi.fn(), onStale })
    expect(relay.joinLive).not.toHaveBeenCalled()
    hear().onStatus!('open')
    expect(relay.joinLive).toHaveBeenCalledTimes(1)
    hear().onLive!({ topic: 'live:q1', event: 'phx_close', payload: { reason: 'gap' } })
    hear().onResync!()
    expect(onStale).toHaveBeenCalledTimes(1)
  })

  it('says the read is stale when a socket after the joined one opens, such as after a renewal', () => {
    const { relay, hear } = fakeRelay('open')
    const onStale = vi.fn()
    relayQuery({ relay, topic: 'q1', token: 't', onRows: vi.fn(), onStale })
    hear().onStatus!('open')
    expect(relay.joinLive).toHaveBeenCalledTimes(1)
    expect(onStale).toHaveBeenCalledTimes(1)
  })

  it("says the read is stale when the person's access changed, and not on another event of theirs", () => {
    const { relay, hear } = fakeRelay('open')
    const onStale = vi.fn()
    relayQuery({ relay, topic: 'q1', token: 't', onRows: vi.fn(), onStale })
    hear().onPublished!({ channel: peopleTopic, event: peopleEvents.rings, payload: {} })
    expect(onStale).not.toHaveBeenCalled()
    hear().onPublished!({ channel: peopleTopic, event: peopleEvents.refresh, payload: {} })
    expect(onStale).toHaveBeenCalledTimes(1)
  })

  it('reads again when joining a channel can expand the parent keys', () => {
    const { relay, hear } = fakeRelay('open')
    const onStale = vi.fn()
    relayQuery({ relay, topic: 'q1', token: 't', onRows: vi.fn(), onStale })
    hear().onJoined!('rooms/2')
    expect(onStale).toHaveBeenCalledTimes(1)
  })

  it('says the read is stale when the relay refuses the join', async () => {
    const { relay } = fakeRelay('open')
    relay.joinLive.mockRejectedValueOnce(new RelayRefusal('rate_limited'))
    const onStale = vi.fn()
    relayQuery({ relay, topic: 'q1', token: 't', onRows: vi.fn(), onStale })
    await vi.waitFor(() => expect(onStale).toHaveBeenCalledTimes(1))
  })

  it('says the query was refused, and not stale, when the changes service refused it', () => {
    const { relay, hear } = fakeRelay('open')
    const onStale = vi.fn()
    const onRefused = vi.fn()
    relayQuery({ relay, topic: 'q1', token: 't', onRows: vi.fn(), onStale, onRefused })
    hear().onLive!({ topic: 'live:q1', event: 'phx_close', payload: { reason: 'refused' } })
    hear().onLive!({ topic: 'live:q1', event: 'phx_close', payload: { reason: 'gap' } })
    expect(onRefused).toHaveBeenCalledTimes(1)
    expect(onStale).not.toHaveBeenCalled()
  })
})
