import { describe, expect, it } from 'vitest'
import { syncSource, type SyncDefinition } from '@protobase/schema'
import { overlapMs, recheckMs } from './overlap'

const synced = (times: { overlap?: string; recheck?: string }) => {
  const source = syncSource({ name: 'crm', url: 'https://crm.test', every: '1 minute', ...(times.overlap && { overlap: times.overlap }) })
  return { name: 'contacts', sync: { source, recheck: times.recheck } as SyncDefinition }
}

describe('the times of a sync', () => {
  it('are two minutes of overlap and no recheck when it names none', () => {
    expect([overlapMs(synced({})), recheckMs(synced({}))]).toEqual([120_000, undefined])
    expect([overlapMs(synced({ overlap: '5 minutes' })), recheckMs(synced({ recheck: '1 hour' }))]).toEqual([300_000, 3_600_000])
  })

  it('name the source or the resource when one is no time', () => {
    expect(() => overlapMs(synced({ overlap: 'soon' }))).toThrow('Sync source "crm" overlap')
    expect(() => recheckMs(synced({ recheck: 'daily' }))).toThrow('Resource "contacts": recheck')
  })
})
