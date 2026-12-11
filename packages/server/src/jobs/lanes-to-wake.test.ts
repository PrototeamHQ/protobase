import { describe, expect, it } from 'vitest'
import { lanesToWake } from './lanes-to-wake'

const idle = (id: string) => ({ id, count: 0 })
const busy = (id: string) => ({ id, count: 1 })

describe('lanesToWake', () => {
  it('wakes one lane per job, taking them in turn from where the last wake stopped', () => {
    const lanes = [idle('a'), idle('b'), idle('c'), idle('d')]
    expect(lanesToWake(lanes, 0, 1)).toEqual({ ids: ['a'], next: 1 })
    expect(lanesToWake(lanes, 1, 1)).toEqual({ ids: ['b'], next: 2 })
    expect(lanesToWake(lanes, 3, 2)).toEqual({ ids: ['d', 'a'], next: 1 })
  })

  it('wakes idle lanes before busy ones, and busy ones only for jobs beyond the idle lanes', () => {
    const lanes = [busy('a'), idle('b'), busy('c'), idle('d')]
    expect(lanesToWake(lanes, 0, 1)).toEqual({ ids: ['b'], next: 2 })
    expect(lanesToWake(lanes, 2, 1)).toEqual({ ids: ['d'], next: 0 })
    expect(lanesToWake(lanes, 0, 3)).toEqual({ ids: ['b', 'd', 'a'], next: 1 })
  })

  it('wakes every lane at most once, however many jobs', () => {
    expect(lanesToWake([idle('a'), busy('b')], 1, 5).ids).toEqual(['a', 'b'])
  })

  it('wakes none without lanes or jobs', () => {
    expect(lanesToWake([], 2, 3)).toEqual({ ids: [], next: 2 })
    expect(lanesToWake([idle('a')], 0, 0)).toEqual({ ids: [], next: 0 })
  })
})
