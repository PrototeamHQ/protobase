import { describe, expect, it } from 'vitest'
import type { MetaData } from './meta-data'
import { metaRefreshInterval } from './replica-refresh'

const meta: MetaData = { etag: '"1"', appName: 'Shop', resources: {}, views: {}, pages: {}, permissions: {} }

describe('metaRefreshInterval', () => {
  it('reads /meta again every 15 seconds on a read replica, however its replication stands', () => {
    expect(metaRefreshInterval({ ...meta, replica: { replication: 'streaming' } })).toBe(15_000)
    expect(metaRefreshInterval({ ...meta, replica: { replication: 'disconnected' } })).toBe(15_000)
  })

  it('never by itself on a primary, nor before the first /meta', () => {
    expect(metaRefreshInterval(meta)).toBe(false)
    expect(metaRefreshInterval(undefined)).toBe(false)
  })
})
