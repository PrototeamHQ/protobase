import { describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import type { Deps } from './deps'
import { forResources } from './hook-scope'
import { buildRegistry } from './registry'
import { requestAccess } from './request-access'
import { readsFirst } from './read-then-write'
import type { PipelineHook } from './types'

const validated = resource('validated')
  .table('validated')
  .fields({ id: f.integer().readOnly(), title: f.text(), version: f.integer().readOnly() })
  .primaryKey((r) => r.id)
  .validate((record) => (record.title === 'no' ? [{ field: 'title', message: 'Not that' }] : undefined))
  .access({ update: (_ctx, record) => record?.title !== 'locked' })

// No version or updated_at column: its ETag hashes the row, which the write's `where` cannot hold
const tags = resource('tags').table('tags').fields({ id: f.integer().readOnly(), name: f.text() }).primaryKey((r) => r.id)

const folders = resource('folders').table('folders').fields({ id: f.integer().readOnly(), version: f.integer().readOnly() }).primaryKey((r) => r.id)

const files = resource('files')
  .table('files')
  .fields({ id: f.integer().readOnly(), folder_id: f.relation('folders'), version: f.integer().readOnly() })
  .primaryKey((r) => r.id)
  .parent((r) => r.folder_id, 'update')

const registry = buildRegistry([validated, tags, folders, files])
const depsWith = (hooks: PipelineHook[] = []) => ({ registry, accessOptions: {}, settingsResources: new Set(), hooks }) as unknown as Deps
const ann = { user: { id: 'ann', roles: ['admin'] } }
const accessTo = (deps: Deps, name: string) => requestAccess(deps, registry.find(name)!, ann)

const update = (ifMatch: string | null) => ({ operation: 'update' as const, key: [1], body: { title: 'x' }, ifMatch })

describe('a write that reads, then writes in a batch', () => {
  it('is a create, update or delete whose checks rest on the stored record, guarded by its ETag column', async () => {
    const deps = depsWith()
    const access = await accessTo(deps, 'validated')
    expect(readsFirst(deps, access, { operation: 'create', body: { title: 'x' } })).toBe(true)
    expect(readsFirst(deps, access, update('*'))).toBe(true)
    expect(readsFirst(deps, access, update(null))).toBe(true)
    expect(readsFirst(deps, access, { operation: 'delete', key: [1], ifMatch: null })).toBe(true)
  })

  it('is no undelete, nor an update of a resource whose ETag only code computes', async () => {
    const deps = depsWith()
    expect(readsFirst(deps, await accessTo(deps, 'validated'), { operation: 'undelete', key: [1], ifMatch: '*' })).toBe(false)
    expect(readsFirst(deps, await accessTo(deps, 'tags'), update('*'))).toBe(false)
  })

  it('is a write under a parent, which `parentChain` checks further, but none that runs a hook in its transaction', async () => {
    const deps = depsWith()
    expect(readsFirst(deps, await accessTo(deps, 'files'), update('*'))).toBe(true)
    const hooked = depsWith([forResources(['validated'], async () => {})])
    expect(readsFirst(hooked, await accessTo(hooked, 'validated'), update('*'))).toBe(false)
  })
})
