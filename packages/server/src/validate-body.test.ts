import { describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import type { Deps } from './deps'
import { buildRegistry } from './registry'
import { requestAccess } from './request-access'
import { validateBody } from './validate-body'

// An operation whose JSON inputs a rule checks key by key, and a rule about a name it does not have
const operations = resource('operations')
  .table('operations')
  .fields({ id: f.integer().readOnly(), kind: f.text(), inputs: f.json() })
  .primaryKey((r) => r.id)
  .validate((record) => {
    const { name } = record.inputs as { name?: unknown }
    return typeof name === 'string' && name.endsWith('.qcow2') ? undefined : [{ field: 'inputs', path: ['name'], message: 'Ends in .qcow2' }]
  })
  .validate((record) => (record.kind === 'stray' ? [{ field: 'kind', message: 'A whole record rule' }, { field: 'elsewhere' as 'kind', path: ['x'], message: 'Not a field' }] : undefined))

const registry = buildRegistry([operations])
const deps = { registry, accessOptions: {}, settingsResources: new Set() } as unknown as Deps
const access = () => requestAccess(deps, registry.find('operations')!, { user: { id: '1', roles: ['admin'] } })

const refusal = (run: () => unknown) => {
  try {
    run()
  } catch (error) {
    return (error as { extras?: { errors?: unknown[] } }).extras?.errors ?? error
  }
  throw new Error('The body was accepted')
}

describe('validateBody', () => {
  it("names the key inside a JSON field a rule's issue is about", async () => {
    const admin = await access()
    expect(refusal(() => validateBody(admin, 'create', { kind: 'disk', inputs: { name: 'root' } }))).toEqual([{ field: 'inputs', path: ['name'], code: 'invalid-record', message: 'Ends in .qcow2' }])
  })

  it('names no path for an issue without one, nor for one about a field the resource does not have', async () => {
    const admin = await access()
    expect(refusal(() => validateBody(admin, 'create', { kind: 'stray', inputs: { name: 'root.qcow2' } }))).toEqual([
      { field: 'kind', code: 'invalid-record', message: 'A whole record rule' },
      { field: '_record', code: 'invalid-record', message: 'Not a field' },
    ])
  })
})
