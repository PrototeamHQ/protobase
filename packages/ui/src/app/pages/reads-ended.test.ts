import { afterEach, describe, expect, it, vi } from 'vitest'
import { readsEnded, readsWaitMs } from './reads-ended'

afterEach(() => vi.useRealTimers())

// Whether the wait ended, after the turns a settled promise takes
const endedAfter = async (reads: Promise<unknown>, ms: number) => {
  vi.useFakeTimers()
  let ended = false
  void readsEnded(reads).then(() => (ended = true))
  await vi.advanceTimersByTimeAsync(ms)
  return ended
}

describe('readsEnded', () => {
  it('ends as the reads do', async () => {
    expect(await endedAfter(Promise.resolve(), 0)).toBe(true)
  })

  it('goes on waiting for reads that have not answered', async () => {
    expect(await endedAfter(new Promise(() => {}), readsWaitMs - 1)).toBe(false)
  })

  it('ends on reads that never answer once it waited as long as the app waits for a read', async () => {
    expect(await endedAfter(new Promise(() => {}), readsWaitMs)).toBe(true)
  })

  it('leaves no timer running once the reads ended', async () => {
    vi.useFakeTimers()
    await readsEnded(Promise.resolve())
    expect(vi.getTimerCount()).toBe(0)
  })
})
