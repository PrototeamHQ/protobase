import { describe, expect, it } from 'vitest'
import { defineRoles, f, resource } from '@protobase/schema'
import { buildRegistry } from './registry'
import { checkAllOrganizations, checkRoleLimits } from './check-roles'

const products = resource('products').table('products').fields({ id: f.integer(), sku: f.text(), published: f.boolean() }).primaryKey((r) => r.id)
const stores = resource('stores').table('stores').fields({ id: f.integer(), organization_id: f.integer(), name: f.text() }).primaryKey((r) => r.id).tenant((r) => r.organization_id)
const registry = buildRegistry([products, stores])
const check = (definitions: Parameters<typeof defineRoles>[0]) => () => checkRoleLimits(registry, defineRoles(definitions).limits)

describe('checkRoleLimits', () => {
  it('accepts fields and filters that fit their resource', () => {
    expect(check({ shop: [{ 'products.read': { fields: ['sku'], filter: 'published = true' } }, 'stores.read'] })).not.toThrow()
  })

  it('refuses limits on names that are not resources, unknown fields and filters that do not fit', () => {
    expect(check({ x: [{ 'costs.read': ['amount'] }] })).toThrow('limits "costs.read" but "costs" is not a resource')
    expect(check({ x: [{ 'products.read': ['sku', 'prise'] }] })).toThrow('lists the field "prise" for "products.read" but products has no such field')
    expect(check({ x: [{ 'products.read': { filter: 'hidden = true' } }] })).toThrow('to a filter that does not fit products')
  })

  it('checks related() against the resource it reads', () => {
    const visits = resource('visits').table('visits').fields({ id: f.integer(), store_id: f.relation('stores'), user_id: f.text() }).primaryKey((r) => r.id)
    const all = buildRegistry([products, stores, visits])
    const related = (term: string) => () => checkRoleLimits(all, defineRoles({ x: [{ 'stores.read': { filter: `name = "a" OR related(${term})` } }] }).limits)
    expect(related('id, visits.store_id, (user_id = @user.id)')).not.toThrow()
    expect(related('id, calls.store_id')).toThrow('the resource "calls", which the app does not have')
    expect(related('shop, visits.store_id')).toThrow('the field "shop", which stores does not have')
    expect(related('id, visits.shop_id')).toThrow('the field "shop_id", which visits does not have')
    expect(related('id, products.id')).toThrow('stores.id with products.id, which do not point at the same resource')
    expect(related('id, visits.store_id, (person = @user.id)')).toThrow('Unknown field "person"')
  })

  it('refuses a filter on an encrypted field, which only ever holds ciphertext', () => {
    const vaults = resource('vaults').table('vaults').fields({ id: f.integer(), iban: f.text().encrypted() }).primaryKey((r) => r.id)
    const limits = defineRoles({ x: [{ 'vaults.read': { filter: 'iban = x or id = 1' } }] }).limits
    expect(() => checkRoleLimits(buildRegistry([vaults]), limits)).toThrow('Field "iban" cannot be filtered on')
  })

  it('refuses an anonymous capability on a tenant-scoped resource', () => {
    expect(check({ anonymous: [{ 'stores.read': ['name'] }] })).toThrow('stores, which is tenant-scoped')
  })

  it('refuses an anonymous filter that reads a tenant-scoped resource, at any depth', () => {
    const visits = resource('visits').table('visits').fields({ id: f.integer(), store_id: f.relation('stores'), product_id: f.relation('products') }).primaryKey((r) => r.id)
    const all = buildRegistry([products, stores, visits])
    const limited = (role: string, filter: string) => () => checkRoleLimits(all, defineRoles({ [role]: [{ 'visits.read': { fields: ['id'], filter } }] }).limits)
    const nested = 'related(product_id, visits.product_id, (NOT related(store_id, stores.id)))'
    for (const filter of ['NOT related(store_id, stores.id)', nested]) {
      expect(limited('anonymous', filter)).toThrow('with related() on stores, which is tenant-scoped')
      expect(limited('member', filter)).not.toThrow()
    }
    expect(limited('anonymous', 'related(product_id, products.id, (published = true))')).not.toThrow()
  })
})

describe('checkAllOrganizations', () => {
  const every = (definitions: Parameters<typeof defineRoles>[0]) => () => checkAllOrganizations(registry, defineRoles(definitions).definitions)

  it('accepts the grant on a resource with a tenant, with the tenant among its fields', () => {
    expect(every({ support: ['stores.read.all_organizations'], triage: [{ 'stores.read.all_organizations': ['organization_id', 'name'] }] })).not.toThrow()
  })

  it('refuses it on a resource without a tenant, an unknown name, and without the tenant field', () => {
    expect(every({ x: ['products.read.all_organizations'] })).toThrow('"products" is not a resource whose records belong to organizations')
    expect(every({ x: ['costs.read.all_organizations'] })).toThrow('"costs" is not a resource whose records belong to organizations')
    expect(every({ x: [{ 'stores.read.all_organizations': ['name'] }] })).toThrow('without "organization_id"')
  })

  it('refuses a filter that follows related() to a resource with a tenant, which is read in one organization', () => {
    const visits = resource('visits').table('visits').fields({ id: f.integer(), organization_id: f.integer(), store_id: f.relation('stores'), product_id: f.relation('products') }).primaryKey((r) => r.id).tenant((r) => r.organization_id)
    const all = buildRegistry([products, stores, visits])
    const limited = (filter: string) => () => checkAllOrganizations(all, defineRoles({ support: [{ 'visits.read.all_organizations': { filter } }] }).definitions)
    expect(limited('NOT related(store_id, stores.id)')).toThrow('with related() on stores, which is tenant-scoped')
    expect(limited('related(product_id, products.id, (published = true))')).not.toThrow()
  })
})
