import { describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { buildRegistry } from '../registry'
import { grantPath, namedKey, parseRight } from './path'
import { underRecord } from './under-record'

const apps = resource('apps').table('apps').fields({ id: f.integer() }).primaryKey((r) => r.id)
const branches = resource('branches').table('branches').fields({ id: f.text(), app_id: f.relation('apps').filterable() })
  .primaryKey((r) => r.id).actionCapabilities({ deploy: 'Deploy', test: 'Test' })
  .recordGrants({ parent: (r) => r.app_id, actions: ['read', 'deploy'] })
const stock = resource('stock').table('stock').fields({ store: f.text(), item: f.bigint() })
  .primaryKey((r) => [r.store, r.item]).recordGrants({ actions: ['read'] })
const registry = buildRegistry([apps, branches, stock])

describe('record right selectors', () => {
  it('uses the entire declared path and distinguishes a string from a number', () => {
    const right = parseRight(registry, ['apps', 3, 'branches', '3', 'action:deploy'])
    expect(right.keys).toEqual([[3], ['3']])
    expect(right.path.map((entry) => entry.name)).toEqual(['apps', 'branches'])
    expect(right.action).toBe('deploy')
  })

  it('accepts a wildcard in any key position and for the action', () => {
    const right = parseRight(registry, ['apps', '*', 'branches', 'main', 'action:*'])
    expect(right.keys).toEqual([undefined, ['main']])
    expect(right.action).toBe('*')
  })

  it('keeps a composite key in one slot with bigint digits intact', () => {
    const key = ['A', '9007199254740993']
    expect(parseRight(registry, ['stock', key, 'action:read']).keys).toEqual([key])
    expect(underRecord(registry, 'org', ['stock', key]).keys).toEqual([key])
  })

  it.each(['9223372036854775808', '0001', '1.0', '1e3', '-0', 2])('rejects a non-canonical bigint %s', (value) => {
    expect(() => namedKey(registry.find('stock')!, ['A', value])).toThrow()
  })

  it('refuses the reserved key wherever a specific record is required', () => {
    expect(() => namedKey(registry.find('branches')!, '*')).toThrow('reserved')
    expect(() => underRecord(registry, 'org', ['apps', 1, 'branches', '*'])).toThrow('reserved')
    expect(namedKey(registry.find('stock')!, ['*', '1'])).toEqual(['*', '1'])
  })

  it('refuses a parent relation with a column the resource has no field for', () => {
    const rows = resource('rows').table('rows').fields({ id: f.integer(), stock_key: f.relation('stock').columns(['store', 'stock_item']), store: f.text() })
      .primaryKey((r) => r.id).recordGrants({ parent: (r) => r.stock_key, actions: ['read'] })
    const built = buildRegistry([stock, rows])
    expect(() => grantPath(built.find('rows')!, built.find)).toThrow('rows.recordGrants needs a field for every column of its parent relation "stock_key": add stock_item')
  })

  it('rejects misplaced, missing, wrongly typed and undeclared selectors', () => {
    for (const right of [
      [], ['apps', 1, 'action:read'], ['branches', 'a', 'action:deploy'], ['apps', '1', 'branches', 'a', 'action:read'],
      ['branches', 1, 'branches', 'a', 'action:read'], ['apps', 1, 'branches', 'a', 'action:test'],
      ['apps', 1, 'branches', 2, 'action:read'], ['stock', 'A', '1', 'action:read'], ['stock', ['A'], 'action:read'],
    ]) expect(() => parseRight(registry, right)).toThrow()
  })

  it('checks action names and rejects create at declaration', () => {
    // @ts-expect-error a record must already exist
    expect(() => branches.recordGrants({ actions: ['create'] })).toThrow('undeclared')
    // @ts-expect-error the action was never declared
    expect(() => branches.recordGrants({ actions: ['deply'] })).toThrow('undeclared')
  })

  it('refuses cyclic paths and a parent without a relation', () => {
    const rows = resource('rows').table('rows').fields({ id: f.integer(), link: f.relation('rows').filterable() }).primaryKey((r) => r.id)
    for (const parent of ['id', 'link'] as const) {
      const { entries, find } = buildRegistry([rows.recordGrants({ parent: (r) => r[parent], actions: ['read'] })])
      expect(() => grantPath(entries[0]!, find)).toThrow(parent === 'link' ? 'Circular' : 'indexed relation')
    }
  })
})
