import type { Db } from '@protobase/query'
import { f, resource } from '@protobase/schema'
import { describe, expect, it } from 'vitest'
import type { Deps } from './deps'
import { buildRegistry } from './registry'
import type { RequestAccess } from './request-access'
import { grantMove } from './write-shared'

describe('grantMove', () => {
  const labels = resource('labels').table('labels').fields({ code: f.text() }).primaryKey((r) => r.code)
  const tags = resource('tags').table('tags').fields({ id: f.integer(), label: f.relation('labels').column('code') })
    .primaryKey((r) => r.id).access({ update: () => false }).recordGrants({ parent: (r) => r.label, actions: ['update'] })
  const registry = buildRegistry([labels, tags])
  const entry = registry.find('tags')!
  const access = { entry, full: entry.model, session: { user: { id: 'anna', roles: [] } }, deps: { registry, accessOptions: {} } as unknown as Deps } as unknown as RequestAccess
  // As Postgres gives a char(7) key back.
  const before = { id: 1, label: 'A      ' }

  it('decides on the parent as stored, not as the caller spelled it', async () => {
    const check = (await grantMove({} as Db, access, before, { label: 'A' }))!
    expect(check({ id: 1, label: 'A      ' })).toBeUndefined()
    expect(() => check({ id: 1, label: 'B      ' })).toThrow('You may not update this tags record')
    // In a text column a trailing space is another key.
    expect(() => check({ id: 1, label: 'A' })).toThrow('You may not update this tags record')
  })

  it('refuses an input naming another parent before the write', async () => {
    await expect(grantMove({} as Db, access, before, { label: 'B' })).rejects.toThrow('You may not update this tags record')
  })
})
