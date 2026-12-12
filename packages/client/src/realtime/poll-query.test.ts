import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NetworkError } from '../network-error'
import { pollQuery } from './poll-query'

const table = { schema: 'public', name: 'docs', columns: {} }

const setup = (reads: (Record<string, unknown>[] | Error)[], limit = 2) => {
  const heard = { changes: [] as unknown[], ready: 0, failed: [] as string[] }
  const read = vi.fn(async () => {
    const next = reads.shift() ?? []
    if (next instanceof Error) throw next
    return next
  })
  const poll = pollQuery({
    table,
    key: ['id'],
    read,
    now: () => new Date('2026-12-01T10:00:00.000Z'),
    onChanges: (changes) => heard.changes.push(...changes.map((change) => `${change.eventType} ${JSON.stringify(change.new)} ${JSON.stringify(change.old)}`)),
    onReady: () => void (heard.ready += 1),
    onFailed: (reason) => void heard.failed.push(reason),
    everyMs: 1000,
    limit,
  })
  return { heard, read, poll }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('pollQuery', () => {
  it('sets what is there at its first read, then tells what came, changed and went, by key', async () => {
    const { heard, read } = setup([[{ id: 1, t: 'a' }], [{ id: 1, t: 'b' }, { id: 2, t: 'c' }], []])
    await vi.advanceTimersByTimeAsync(0)
    expect(heard.ready).toBe(1)
    expect(read).toHaveBeenCalledWith(3)
    await vi.advanceTimersByTimeAsync(1000)
    await vi.advanceTimersByTimeAsync(1000)
    expect(heard.changes).toEqual(['UPDATE {"id":1,"t":"b"} {"id":1,"t":"a"}', 'INSERT {"id":2,"t":"c"} {}', 'DELETE {} {"id":1,"t":"b"}', 'DELETE {} {"id":2,"t":"c"}'])
  })

  it('tries a read that got no answer again at the next, and stops for a filter that keeps more rows than it reads', async () => {
    const { heard, read } = setup([new NetworkError(), [{ id: 1 }], [{ id: 1 }, { id: 2 }, { id: 3 }]])
    await vi.advanceTimersByTimeAsync(0)
    expect(heard.failed).toEqual(['The server could not be reached'])
    await vi.advanceTimersByTimeAsync(1000)
    expect(heard.ready).toBe(1)
    await vi.advanceTimersByTimeAsync(1000)
    expect(heard.failed.at(-1)).toBe('docs is read again in place of live changes, at most 2 rows, and this filter keeps more')
    await vi.advanceTimersByTimeAsync(5000)
    expect(read).toHaveBeenCalledTimes(3)
  })

  it('is ready again once a read succeeds after one failed', async () => {
    const { heard } = setup([[{ id: 1 }], new NetworkError(), [{ id: 1 }, { id: 2 }]])
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(1000)
    expect(heard).toMatchObject({ ready: 1, failed: ['The server could not be reached'] })
    await vi.advanceTimersByTimeAsync(1000)
    expect(heard).toMatchObject({ ready: 2, changes: ['INSERT {"id":2} {}'] })
  })

  it('reads no more once stopped', async () => {
    const { read, poll } = setup([[], []])
    await vi.advanceTimersByTimeAsync(0)
    poll.stop()
    await vi.advanceTimersByTimeAsync(5000)
    expect(read).toHaveBeenCalledTimes(1)
  })
})
