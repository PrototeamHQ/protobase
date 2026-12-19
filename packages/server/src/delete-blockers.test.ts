import { describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import type { ForeignKey } from './blocking-constraints'
import { deleteBlockers, type SeenResource } from './delete-blockers'
import { buildRegistry } from './registry'

const companies = resource('companies').table('crm.companies').fields({ id: f.integer() }).primaryKey((r) => r.id)
const orders = resource('orders').table('crm.orders').fields({ id: f.integer(), company_id: f.relation('companies').filterable() }).primaryKey((r) => r.id)
const people = resource('people').table('people').fields({ id: f.integer(), company_id: f.relation('companies') }).primaryKey((r) => r.id)
const sites = resource('sites').table('sites').fields({ a: f.integer(), b: f.integer() }).primaryKey((r) => [r.a, r.b])

const registry = buildRegistry([companies, orders, people, sites])
const model = (name: string) => registry.find(name)!.model
const seen = (...names: string[]): SeenResource[] => names.map((name) => ({ model: model(name), list: true }))

// The tables in `public` are the ones a bare name finds, as on the default search path
type Table = { schema: string; table: string; columns: string[] }
const key = (schema: string, table: string, columns: string[], referenced: Table): ForeignKey => ({ name: `${table}_fkey`, schema, table, visible: schema === 'public', columns, referenced: { ...referenced, visible: referenced.schema === 'public' } })
const toCompanies = (schema: string, table: string, column = 'company_id') => key(schema, table, [column], { schema: 'crm', table: 'companies', columns: ['id'] })

describe('deleteBlockers', () => {
  it('names the resource and filterable field the caller lists the records pointing at a resource with', () => {
    expect(deleteBlockers([toCompanies('crm', 'orders')], [model('companies')], seen('companies', 'orders'))).toEqual({ companies: { pointing: [{ resource: 'orders', field: 'company_id' }] } })
  })

  it('leaves out a resource nothing points at', () => {
    expect(deleteBlockers([toCompanies('crm', 'orders')], [model('orders')], seen('companies', 'orders'))).toEqual({})
  })

  it('marks a key the caller cannot follow as unseen: no resource they list reads its table', () => {
    expect(deleteBlockers([toCompanies('billing', 'invoices')], [model('companies')], seen('companies', 'orders'))).toEqual({ companies: { pointing: [], unseen: true } })
    expect(deleteBlockers([toCompanies('crm', 'orders')], [model('companies')], [{ model: model('orders'), list: false }])).toEqual({ companies: { pointing: [], unseen: true } })
  })

  it('marks a key unseen when the caller cannot filter by its field', () => {
    expect(deleteBlockers([toCompanies('public', 'people')], [model('companies')], seen('people'))).toEqual({ companies: { pointing: [], unseen: true } })
  })

  it('marks a key unseen when it does not point at the single key the records are addressed by', () => {
    const toSites = key('crm', 'orders', ['company_id'], { schema: 'public', table: 'sites', columns: ['a'] })
    expect(deleteBlockers([toSites], [model('sites')], seen('orders'))).toEqual({ sites: { pointing: [], unseen: true } })
    const toName = key('crm', 'orders', ['company_id'], { schema: 'crm', table: 'companies', columns: ['name'] })
    expect(deleteBlockers([toName], [model('companies')], seen('orders'))).toEqual({ companies: { pointing: [], unseen: true } })
  })

  it('matches a model without a schema only to the table its bare name finds on the search path', () => {
    const owners = resource('owners').table('owners').fields({ id: f.integer() }).primaryKey((r) => r.id)
    const logs = resource('logs').table('logs').fields({ id: f.integer(), owner_id: f.relation('owners').filterable() }).primaryKey((r) => r.id)
    const both = buildRegistry([owners, logs])
    const named = (name: string) => both.find(name)!.model
    const list = [named('owners'), named('logs')].map((each) => ({ model: each, list: true }))
    // archive.logs points at archive.owners, another table than the public owners the resource reads
    const elsewhere = key('archive', 'logs', ['owner_id'], { schema: 'archive', table: 'owners', columns: ['id'] })
    expect(deleteBlockers([elsewhere], [named('owners')], list)).toEqual({})
    const here = key('public', 'logs', ['owner_id'], { schema: 'public', table: 'owners', columns: ['id'] })
    expect(deleteBlockers([here], [named('owners')], list)).toEqual({ owners: { pointing: [{ resource: 'logs', field: 'owner_id' }] } })
  })

  it('keeps every relation it can follow beside the ones it cannot', () => {
    const blockers = deleteBlockers([toCompanies('crm', 'orders'), toCompanies('billing', 'invoices')], [model('companies')], seen('orders'))
    expect(blockers).toEqual({ companies: { pointing: [{ resource: 'orders', field: 'company_id' }], unseen: true } })
  })
})
