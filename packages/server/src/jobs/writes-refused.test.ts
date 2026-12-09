import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { refusesWrites, writeWhenAllowed } from './writes-refused'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

const refused = () => Object.assign(new Error('the app is read-only while it is being updated'), { code: '25006' })

describe('refusesWrites', () => {
  it('is SQLSTATE 25006 alone', () => {
    expect(refusesWrites(refused())).toBe(true)
    expect(refusesWrites(Object.assign(new Error('unique'), { code: '23505' }))).toBe(false)
    expect(refusesWrites(null)).toBe(false)
  })
})

describe('writeWhenAllowed', () => {
  it('writes once when the database takes it', async () => {
    const write = vi.fn(async () => {})
    const tries = await writeWhenAllowed(write, vi.fn())
    await vi.advanceTimersByTimeAsync(60_000)
    expect(write).toHaveBeenCalledTimes(1)
    await tries.stop()
  })

  it('throws a first error that is not the refusal', async () => {
    const write = vi.fn().mockRejectedValue(new Error('broken'))
    await expect(writeWhenAllowed(write, vi.fn())).rejects.toThrow('broken')
  })

  it('tries a refused write again every 5 seconds until it passes', async () => {
    const write = vi.fn().mockRejectedValueOnce(refused()).mockRejectedValueOnce(refused()).mockResolvedValue(undefined)
    const report = vi.fn()
    const tries = await writeWhenAllowed(write, report)
    await vi.advanceTimersByTimeAsync(4_999)
    expect(write).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(write).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(5_000)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(write).toHaveBeenCalledTimes(3)
    expect(report).not.toHaveBeenCalled()
    await tries.stop()
  })

  it('reports a later error that is not the refusal and tries no more', async () => {
    const broken = new Error('broken')
    const write = vi.fn().mockRejectedValueOnce(refused()).mockRejectedValueOnce(broken)
    const report = vi.fn()
    const tries = await writeWhenAllowed(write, report)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(write).toHaveBeenCalledTimes(2)
    expect(report).toHaveBeenCalledWith(broken)
    await tries.stop()
  })

  it('stops trying on stop, after the try under way', async () => {
    let finish = () => {}
    const write = vi.fn().mockRejectedValueOnce(refused()).mockImplementationOnce(() => new Promise<void>((_, reject) => { finish = () => reject(refused()) }))
    const tries = await writeWhenAllowed(write, vi.fn())
    await vi.advanceTimersByTimeAsync(5_000)
    let stopped = false
    const stopping = tries.stop().then(() => { stopped = true })
    await vi.advanceTimersByTimeAsync(0)
    expect(stopped).toBe(false)
    finish()
    await stopping
    await vi.advanceTimersByTimeAsync(60_000)
    expect(write).toHaveBeenCalledTimes(2)
  })
})
