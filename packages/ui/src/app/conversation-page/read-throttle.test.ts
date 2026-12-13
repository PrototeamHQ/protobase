import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readThrottle } from './read-throttle'

describe('readThrottle', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('writes the first move at once and the furthest of the next ones at the end of the interval', () => {
    const written: number[] = []
    const readTo = readThrottle(5000, (furthest) => written.push(furthest))
    readTo(10)
    expect(written).toEqual([10])
    readTo(12)
    readTo(15)
    readTo(11)
    expect(written).toEqual([10])
    vi.advanceTimersByTime(5000)
    expect(written).toEqual([10, 15])
  })

  it('writes at once again after a quiet interval', () => {
    const written: number[] = []
    const readTo = readThrottle(5000, (furthest) => written.push(furthest))
    readTo(1)
    vi.advanceTimersByTime(6000)
    readTo(2)
    expect(written).toEqual([1, 2])
  })
})
