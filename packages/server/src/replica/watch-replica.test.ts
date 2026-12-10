import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Db } from '@protobase/query'
import type { ReplicaRow } from './replica-state'
import { watchReplica } from './watch-replica'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

const db = {} as Db
const primary: ReplicaRow = { inRecovery: false, receiving: false, receiverStatus: null, replayedAll: true, replayedAt: null, replayAgeSeconds: null }
const streaming: ReplicaRow = { inRecovery: true, receiving: true, receiverStatus: 'streaming', replayedAll: true, replayedAt: 1_785_585_600, replayAgeSeconds: 1 }
const disconnected: ReplicaRow = { ...streaming, receiving: false, receiverStatus: null }

describe('watchReplica', () => {
  it('reads a primary once and never again', async () => {
    const read = vi.fn().mockResolvedValue(primary)
    const watch = await watchReplica(db, vi.fn(), { read })
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(read).toHaveBeenCalledTimes(1)
    expect(watch.state()).toBeUndefined()
    await watch.stop()
  })

  it('reads a replica again every 15 seconds and keeps what it read', async () => {
    const read = vi.fn().mockResolvedValueOnce(streaming).mockResolvedValue(disconnected)
    const watch = await watchReplica(db, vi.fn(), { read })
    expect(watch.state()).toEqual({ replication: 'streaming' })
    await vi.advanceTimersByTimeAsync(14_999)
    expect(watch.state()).toEqual({ replication: 'streaming' })
    await vi.advanceTimersByTimeAsync(1)
    expect(read).toHaveBeenCalledTimes(2)
    expect(watch.state()).toEqual({ replication: 'disconnected', replayedAt: '2026-08-01T12:00:00.000Z' })
    await watch.stop()
  })

  it('reports a failed read and keeps the last state', async () => {
    const failure = new Error('connection lost')
    const read = vi.fn().mockResolvedValueOnce(streaming).mockRejectedValueOnce(failure).mockResolvedValue(disconnected)
    const report = vi.fn()
    const watch = await watchReplica(db, report, { read })
    await vi.advanceTimersByTimeAsync(15_000)
    expect(report).toHaveBeenCalledWith(failure)
    expect(watch.state()).toEqual({ replication: 'streaming' })
    await vi.advanceTimersByTimeAsync(15_000)
    expect(watch.state()).toEqual({ replication: 'disconnected', replayedAt: '2026-08-01T12:00:00.000Z' })
    await watch.stop()
  })

  it('throws the first read error', async () => {
    await expect(watchReplica(db, vi.fn(), { read: vi.fn().mockRejectedValue(new Error('unreachable')) })).rejects.toThrow('unreachable')
  })

  it('reads no more once stopped, after the read under way', async () => {
    let finish = () => {}
    const read = vi.fn().mockResolvedValueOnce(streaming).mockReturnValueOnce(new Promise<ReplicaRow>((resolve) => (finish = () => resolve(disconnected))))
    const watch = await watchReplica(db, vi.fn(), { read })
    await vi.advanceTimersByTimeAsync(15_000)
    let stopped = false
    const stopping = watch.stop().then(() => (stopped = true))
    await vi.advanceTimersByTimeAsync(0)
    expect(stopped).toBe(false)
    finish()
    await stopping
    await vi.advanceTimersByTimeAsync(60_000)
    expect(read).toHaveBeenCalledTimes(2)
  })
})
