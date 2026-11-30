import type { Db } from '@protobase/query'
import { describe, expect, it, vi } from 'vitest'
import { startRealtimePrune } from './realtime-prune'

describe('startRealtimePrune', () => {
  it("runs the other tables' prunes on its schedule, such as the token revocations' cleanup, whatever the realtime ones did", async () => {
    const others = vi.fn(async () => {})
    const report = vi.fn()
    // A database the realtime prune fails on, so only the steps after it show they ran.
    const prune = startRealtimePrune({ db: {} as Db, statementTimeoutMs: 1000, relayed: false, sqlSends: false, others: [others], report })
    await prune.stop()
    expect(others).toHaveBeenCalledTimes(1)
    expect(report).toHaveBeenCalledTimes(1)
  })
})
