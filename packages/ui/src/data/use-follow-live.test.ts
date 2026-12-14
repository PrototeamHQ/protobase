import { afterEach, describe, expect, it, vi } from 'vitest'
import { pollLive } from './use-follow-live'

afterEach(() => void vi.useRealTimers())

describe('pollLive', () => {
  it('reads again every pollMs until stopped', () => {
    vi.useFakeTimers()
    const onResync = vi.fn()
    const stop = pollLive({ resources: [], onChanges: () => {}, onResync }, 5_000)
    vi.advanceTimersByTime(4_999)
    expect(onResync).not.toHaveBeenCalled()
    vi.advanceTimersByTime(10_001)
    expect(onResync).toHaveBeenCalledTimes(3)
    stop()
    vi.advanceTimersByTime(30_000)
    expect(onResync).toHaveBeenCalledTimes(3)
  })
})
