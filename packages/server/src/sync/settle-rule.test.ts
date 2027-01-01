import { describe, expect, it } from 'vitest'
import { settle, type Met, type PendingState } from './settle-rule'

const met = (state: PendingState, more: Partial<Met> = {}): Met => ({ state, isOurs: false, isOld: false, isKept: false, hasKept: false, stale: false, late: false, ...more })

describe('settle', () => {
  it('is over when the source has our value, which the log says unless the source confirmed it before', () => {
    expect(settle(met('waiting', { isOurs: true }), 'ask')).toEqual({ over: true, event: 'same' })
    expect(settle(met('conflict', { isOurs: true, hasKept: true }), 'ask')).toEqual({ over: true, event: 'same' })
    expect(settle(met('confirmed', { isOurs: true }), 'ask')).toEqual({ over: true })
  })

  it('keeps ours while the source has the value it was made from', () => {
    for (const conflict of ['ask', 'ours', 'theirs'] as const) expect(settle(met('waiting', { isOld: true }), conflict)).toEqual({ over: false })
  })

  it('decides nothing of a change on its way, or by an answer from before the source took our last one', () => {
    for (const more of [{ isOurs: true }, { isOld: true }, {}]) {
      expect(settle(met('sending', more), 'theirs')).toEqual({ over: false })
      expect(settle(met('waiting', { ...more, stale: true }), 'theirs')).toEqual({ over: false })
    }
  })

  it('takes what came over a confirmed change, but not the value before it while the source may still show that', () => {
    expect(settle(met('confirmed'), 'ask')).toEqual({ over: true })
    expect(settle(met('confirmed', { isOld: true, late: true }), 'ask')).toEqual({ over: false })
    expect(settle(met('confirmed', { isOld: true }), 'ask')).toEqual({ over: true })
  })

  it('follows the setting when both sides changed the field, also once it is a conflict', () => {
    for (const state of ['waiting', 'conflict'] as const) {
      expect(settle(met(state), 'theirs')).toEqual({ over: true, event: 'kept_theirs' })
      expect(settle(met(state), 'ours')).toEqual({ over: false, becomes: { state: 'waiting', takes: 'old_value' }, event: 'kept_ours' })
      expect(settle(met(state), 'ask')).toEqual({ over: false, becomes: { state: 'conflict', takes: 'source_value' }, event: 'conflict' })
    }
  })

  it('leaves a conflict as it is while the source keeps its value, and ends it when that is ours again to change', () => {
    expect(settle(met('conflict', { hasKept: true, isKept: true }), 'ask')).toEqual({ over: false })
    expect(settle(met('conflict', { hasKept: true, isOld: true }), 'ask')).toEqual({ over: false, becomes: { state: 'waiting' }, event: 'over' })
  })

  it('never lets a change go that waits while the source has another value', () => {
    expect(settle(met('waiting', { hasKept: true, isKept: true }), 'ask')).toMatchObject({ over: false, becomes: { state: 'conflict' } })
  })

  it('keeps a refused change refused, beside what the source has now', () => {
    expect(settle(met('failed'), 'ask')).toEqual({ over: false, becomes: { state: 'failed', takes: 'source_value' }, event: 'conflict' })
    expect(settle(met('failed'), 'ours')).toEqual({ over: false, becomes: { state: 'failed', takes: 'old_value' } })
    expect(settle(met('failed', { hasKept: true, isOld: true }), 'ask')).toEqual({ over: false, becomes: { state: 'failed' } })
    expect(settle(met('failed', { isOld: true }), 'ask')).toEqual({ over: false })
  })
})
