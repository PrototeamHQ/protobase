import { describe, expect, it } from 'vitest'
import { presenceState, type PresenceEvent } from './presence-state'

const meta = (ref: string, name: string, prev?: string) => ({ phx_ref: ref, ...(prev && { phx_ref_prev: prev }), name })

describe('presence state', () => {
  it('takes the state after a join, then diffs, and lists each key as realtime-js does', () => {
    const events: PresenceEvent[] = []
    const presence = presenceState((event) => events.push(event))
    expect(presence.hear('presence_state', { ann: { metas: [meta('a1', 'Ann')] } })).toBe(true)
    presence.hear('presence_diff', { joins: { bob: { metas: [meta('b1', 'Bob')] } }, leaves: {} })
    // Ann's track replaced her presence: the new one joins with phx_ref_prev, the old one leaves.
    presence.hear('presence_diff', { joins: { ann: { metas: [meta('a2', 'Ann K', 'a1')] } }, leaves: { ann: { metas: [meta('a1', 'Ann')] } } })
    presence.hear('presence_diff', { joins: {}, leaves: { bob: { metas: [meta('b1', 'Bob')] } } })
    expect(presence.list()).toEqual({ ann: [{ presence_ref: 'a2', name: 'Ann K' }] })
    expect(events).toEqual([
      { event: 'join', key: 'ann', currentPresences: [], newPresences: [{ presence_ref: 'a1', name: 'Ann' }] },
      { event: 'sync' },
      { event: 'join', key: 'bob', currentPresences: [], newPresences: [{ presence_ref: 'b1', name: 'Bob' }] },
      { event: 'sync' },
      { event: 'join', key: 'ann', currentPresences: [{ presence_ref: 'a1', name: 'Ann' }], newPresences: [{ presence_ref: 'a2', name: 'Ann K' }] },
      { event: 'leave', key: 'ann', currentPresences: [{ presence_ref: 'a2', name: 'Ann K' }], leftPresences: [{ presence_ref: 'a1', name: 'Ann' }] },
      { event: 'sync' },
      { event: 'leave', key: 'bob', currentPresences: [], leftPresences: [{ presence_ref: 'b1', name: 'Bob' }] },
      { event: 'sync' },
    ])
  })

  it('names who joined and left since what it kept when a new state comes, as after a reconnect', () => {
    const events: PresenceEvent[] = []
    const presence = presenceState((event) => events.push(event))
    presence.hear('presence_state', { ann: { metas: [meta('a1', 'Ann')] }, bob: { metas: [meta('b1', 'Bob')] } })
    events.length = 0
    presence.hear('presence_state', { ann: { metas: [meta('a1', 'Ann'), meta('a3', 'Ann')] }, cy: { metas: [meta('c1', 'Cy')] } })
    expect(events).toEqual([
      { event: 'join', key: 'ann', currentPresences: [{ presence_ref: 'a1', name: 'Ann' }], newPresences: [{ presence_ref: 'a3', name: 'Ann' }] },
      { event: 'join', key: 'cy', currentPresences: [], newPresences: [{ presence_ref: 'c1', name: 'Cy' }] },
      { event: 'leave', key: 'bob', currentPresences: [], leftPresences: [{ presence_ref: 'b1', name: 'Bob' }] },
      { event: 'sync' },
    ])
    expect(Object.keys(presence.list())).toEqual(['ann', 'cy'])
  })

  it('keeps keys such as __proto__ and constructor as any other', () => {
    const presence = presenceState(() => {})
    presence.hear('presence_state', JSON.parse('{"__proto__":{"metas":[{"phx_ref":"p1","name":"P"}]}}') as Record<string, unknown>)
    presence.hear('presence_diff', { joins: { constructor: { metas: [meta('c1', 'C')] } }, leaves: { toString: { metas: [meta('t1', 'T')] } } })
    expect(Object.entries(presence.list())).toEqual([
      ['__proto__', [{ presence_ref: 'p1', name: 'P' }]],
      ['constructor', [{ presence_ref: 'c1', name: 'C' }]],
    ])
  })

  it('takes no other frame, and forgets everyone once cleared', () => {
    const presence = presenceState(() => {})
    expect(presence.hear('presence_diff', { joins: [] })).toBe(false)
    expect(presence.hear('client_event', {})).toBe(false)
    presence.hear('presence_state', { ann: { metas: [meta('a1', 'Ann')] } })
    presence.clear()
    expect(presence.list()).toEqual({})
  })
})
