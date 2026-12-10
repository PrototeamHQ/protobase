import { describe, expect, it, vi } from 'vitest'
import type { Db } from '@protobase/query'
import { announceCalls } from './announce-calls'
import type { CallItem } from './call-reads'

const db = {} as Db
const record = { resource: 'conversations', key: '7' }
const items = [{ id: 'c1', started_by: 'u1', ended_at: null }] as unknown as CallItem[]

describe('announceCalls', () => {
  it("announces on the record's relay channel alone in an app with the relay, without the calls", async () => {
    const relay = vi.fn(async () => {})
    const channels = vi.fn()
    await announceCalls(relay, channels)(db, record, items)
    expect(relay).toHaveBeenCalledWith(db, record)
    expect(channels).not.toHaveBeenCalled()
  })

  it("announces on the record's own channel without the relay", async () => {
    const broadcast = vi.fn(async () => {})
    await announceCalls(undefined, () => ({ broadcast }))(db, record, items)
    expect(broadcast).toHaveBeenCalledWith({ resource: 'conversations', key: '7', event: 'calls', payload: { items } })
  })
})
