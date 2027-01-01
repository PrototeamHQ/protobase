import { describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { checkParents, parentWarnings } from './check-parents'
import { buildRegistry } from './registry'

const vms = resource('vms').table('vms').fields({ id: f.integer(), name: f.text() }).primaryKey((r) => r.id)
const pairs = resource('pairs').table('pairs').fields({ a: f.integer(), b: f.integer() }).primaryKey((r) => [r.a, r.b])
const operations = (target: string) =>
  resource('operations').table('operations').fields({ id: f.integer(), vm_id: f.relation(target) }).primaryKey((r) => r.id).parent((r) => r.vm_id, 'update')

describe('checkParents', () => {
  it('takes a relation to a resource with a key of one field', () => {
    expect(() => checkParents(buildRegistry([vms, operations('vms')]))).not.toThrow()
  })

  it('names a resource the app does not have, and one with a key of two fields', () => {
    expect(() => checkParents(buildRegistry([vms, operations('gone')]))).toThrow('operations parent "vm_id": unknown resource "gone"')
    expect(() => checkParents(buildRegistry([pairs, operations('pairs')]))).toThrow('operations parent "vm_id": "pairs" has a key of 2 fields, not one')
  })
})

describe('a parent its records name by resource and key', () => {
  const links = (among: Record<string, string>) =>
    resource('links').table('links').fields({ id: f.integer(), of: f.text(), key: f.text() }).primaryKey((r) => r.id).parentNamedBy((r) => ({ resource: r.of, key: r.key }), among)

  it('is given with its one key field', () => {
    expect(() => checkParents(buildRegistry([vms, links({ vms: 'id' })]))).not.toThrow()
    expect(() => checkParents(buildRegistry([vms, links({ vms: 'name' })]))).toThrow('links parentNamedBy: the key of "vms" is "id", not "name"')
    expect(() => checkParents(buildRegistry([pairs, links({ pairs: 'a' })]))).toThrow('links parentNamedBy: the key of "pairs" is "a" and "b", not "a"')
    expect(() => checkParents(buildRegistry([links({ gone: 'id' })]))).toThrow('links parentNamedBy: unknown resource "gone"')
    expect(() => checkParents(buildRegistry([links({ links: 'id' })]))).toThrow('links parentNamedBy: a record cannot name one of "links" itself')
  })

  it('is named by text fields', () => {
    expect(() => resource('links').table('links').fields({ id: f.integer(), of: f.text() }).primaryKey((r) => r.id).parentNamedBy((r) => ({ resource: r.of, key: r.id }), {}).toModel()).toThrow('parentNamedBy needs text fields, and "id" is none')
  })
})

describe('parentWarnings', () => {
  const apps = (access: 'read' | 'update') =>
    resource('apps').table('apps').fields({ id: f.integer(), org_id: f.integer(), vm_id: f.relation('vms') }).primaryKey((r) => r.id)
      .tenant((r) => r.org_id, { across: 'memberships' }).parent((r) => r.vm_id, access)

  it('names a resource listed across tenants that keeps to the parents its readers read', () => {
    expect(parentWarnings(buildRegistry([vms, apps('read')]))).toEqual([`"apps" keeps to the parents its readers read (.parent(..., 'read')), so its lists read the caller's own tenant only: tenantAcross is ignored`])
    expect(parentWarnings(buildRegistry([vms, apps('update'), operations('vms')]))).toEqual([])
  })
})
