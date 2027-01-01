import { describe, expect, it } from 'vitest'
import { SourceError } from '../../packages/server/src/sync/source-error'
import { answered, block, blockedUntil } from '../../packages/server/src/sync/source-state'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { withApp } from './with-app'

describe.skipIf(!(await postgresTemplateReady('jobs')))('a source that asks to wait', () => {
  const { open } = withApp()

  it('is left alone as long as it asked, whatever it answers meanwhile to requests that were on their way', async () => {
    const { db } = await open()
    const until = await block(db, 'crm', new SourceError('wait', 'GET contacts: 429', { waitMs: 3_600_000 }))
    expect(await block(db, 'crm', new SourceError('wait', 'GET companies: 429', { waitMs: 10_000 }))).toEqual(until)
    await answered(db, 'crm')
    expect(await blockedUntil(db, 'crm')).toEqual(until)
  })
})
