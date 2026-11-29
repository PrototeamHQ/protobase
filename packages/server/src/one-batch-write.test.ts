import { describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import type { Deps } from './deps'
import { forResources } from './hook-scope'
import { buildRegistry } from './registry'
import { requestAccess } from './request-access'
import { batchable } from './one-batch-write'
import type { PipelineHook } from './types'

const notes = resource('notes')
  .table('notes')
  .fields({ id: f.integer().readOnly(), title: f.text(), version: f.integer().readOnly() })
  .primaryKey((r) => r.id)

// No version or updated_at column: its ETag hashes the row, which only code computes
const tags = resource('tags').table('tags').fields({ id: f.integer().readOnly(), name: f.text() }).primaryKey((r) => r.id)

const ruled = resource('ruled')
  .table('ruled')
  .fields({ id: f.integer().readOnly(), title: f.text(), version: f.integer().readOnly() })
  .primaryKey((r) => r.id)
  .access({ update: (_ctx, record) => record?.title !== 'locked' })

const validated = resource('validated')
  .table('validated')
  .fields({ id: f.integer().readOnly(), title: f.text(), version: f.integer().readOnly() })
  .primaryKey((r) => r.id)
  .validate((record) => (record.title === 'no' ? [{ field: 'title', message: 'Not that' }] : undefined))

const registry = buildRegistry([notes, tags, ruled, validated])
const depsWith = (hooks: PipelineHook[] = []) => ({ registry, accessOptions: {}, settingsResources: new Set(), hooks }) as unknown as Deps
const ann = { user: { id: 'ann', roles: ['admin'] } }
const accessTo = (deps: Deps, name: string) => requestAccess(deps, registry.find(name)!, ann)

const update = (ifMatch: string | null) => ({ operation: 'update' as const, key: [1], body: { title: 'x' }, ifMatch })

describe('a write sent as one batch', () => {
  it('is a create, an update with If-Match and a delete of a plain resource', async () => {
    const deps = depsWith()
    const access = await accessTo(deps, 'notes')
    expect(batchable(deps, access, { operation: 'create', body: { title: 'x' } })).toBe(true)
    expect(batchable(deps, access, update('"vabc"'))).toBe(true)
    expect(batchable(deps, access, update('*'))).toBe(true)
    expect(batchable(deps, access, { operation: 'delete', key: [1], ifMatch: null })).toBe(true)
  })

  it('is no update without If-Match, which answers 404 or 428 as the stored record decides, nor an undelete', async () => {
    const deps = depsWith()
    const access = await accessTo(deps, 'notes')
    expect(batchable(deps, access, update(null))).toBe(false)
    expect(batchable(deps, access, { operation: 'undelete', key: [1], ifMatch: '*' })).toBe(false)
  })

  it('is no write with an ETag only code computes, a rule or `.validate()` rule on the stored record', async () => {
    const deps = depsWith()
    expect(batchable(deps, await accessTo(deps, 'tags'), update('"habc"'))).toBe(false)
    expect(batchable(deps, await accessTo(deps, 'tags'), update('*'))).toBe(true)
    expect(batchable(deps, await accessTo(deps, 'ruled'), update('*'))).toBe(false)
    expect(batchable(deps, await accessTo(deps, 'validated'), update('*'))).toBe(false)
  })

  it('is no write of a resource a hook acts on, while hooks of other resources and unscoped hooks decide as they say', async () => {
    const elsewhere = depsWith([forResources(['tags'], async () => {})])
    expect(batchable(elsewhere, await accessTo(elsewhere, 'notes'), update('*'))).toBe(true)
    const here = depsWith([forResources(['notes'], async () => {})])
    expect(batchable(here, await accessTo(here, 'notes'), update('*'))).toBe(false)
    const everywhere = depsWith([async () => {}])
    expect(batchable(everywhere, await accessTo(everywhere, 'notes'), update('*'))).toBe(false)
  })
})
