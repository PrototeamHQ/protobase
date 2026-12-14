import { describe, expect, it, vi } from 'vitest'
import type { Db } from '@protobase/query'
import { announceCalls } from './announce-calls'

const db = {} as Db
const record = { resource: 'conversations', key: '7' }

describe('announceCalls', () => {
  it("announces on the record's relay channel alone when the relay carries its resource's calls, without the calls", async () => {
    const announce = vi.fn(async () => {})
    const channels = vi.fn()
    await announceCalls({ resources: new Set(['conversations']), announce }, channels)(db, record)
    expect(announce).toHaveBeenCalledWith(db, record)
    expect(channels).not.toHaveBeenCalled()
  })

  it("announces on the record's own channel in an app with the relay when the relay does not carry its resource's calls", async () => {
    const announce = vi.fn(async () => {})
    const broadcast = vi.fn(async () => {})
    await announceCalls({ resources: new Set(['rooms']), announce }, () => ({ broadcast }))(db, record)
    expect(announce).not.toHaveBeenCalled()
    expect(broadcast).toHaveBeenCalledWith({ resource: 'conversations', key: '7', event: 'calls', payload: {} })
  })

  it("announces on the record's own channel without the relay, without the calls, which a visitor there may not read", async () => {
    const broadcast = vi.fn(async () => {})
    await announceCalls(undefined, () => ({ broadcast }))(db, record)
    expect(broadcast).toHaveBeenCalledWith({ resource: 'conversations', key: '7', event: 'calls', payload: {} })
  })
})
