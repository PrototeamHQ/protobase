import { describe, expect, it, vi } from 'vitest'
import { f } from '../fields'
import { resource } from '../resource'
import { where } from './combine'
import { resolveAccess } from './resolve'
import { defineRoles } from './roles'

const roles = defineRoles({ none: [], admin: ['*'], owner: ['orders.read.own'], viewer: [{ 'orders.read': { filter: 'id = 3' } }] })
const plain = resource('orders').table('orders').fields({ id: f.integer(), owner_id: f.text() })
  .primaryKey((r) => r.id).owner((r) => r.owner_id).actionCapabilities({ approve: 'Approve' })
const orders = plain.recordGrants({ actions: ['read', 'approve'] })
const approve = orders.actionCapability('approve')
const model = orders.toModel()
const user = { id: 'alice', roles: ['none'] }
const recordFilter = () => where.in('id', [7])

describe('record rights in the role rule', () => {
  it('only adds a row filter for the declared operations', async () => {
    const access = await resolveAccess(orders, { user, recordFilter }, { roles })
    expect(access.operations).toEqual({ read: true, list: true, create: false, update: false, delete: false })
    expect(access.rowFilter.read).toMatchObject({ kind: 'in', values: [{ value: 7 }] })
    expect(await roles.can(approve)({ user, model, recordFilter })).toEqual(recordFilter())
  })

  it('needs no record predicate for a full role or a resource without the opt-in', async () => {
    const filter = vi.fn(recordFilter)
    const admin = await resolveAccess(orders, { user: { roles: ['admin'] }, recordFilter: filter }, { roles })
    const other = await resolveAccess(plain, { user, recordFilter: filter }, { roles })
    expect(admin.rowFilter).toEqual({})
    expect(other.operations.read).toBe(false)
    expect(filter).not.toHaveBeenCalled()
  })

  it('combines other rows with the grant but preserves an explicitly scoped question', async () => {
    const owner = { user: { ...user, roles: ['owner'] }, model, recordFilter }
    const own = where.eq('owner_id', user.id)
    expect(await roles.can('orders.read.own')(owner)).toEqual(own)
    expect(await roles.can('orders.read')(owner)).toMatchObject({ kind: 'or', args: [recordFilter(), own] })
    const viewer = { ...user, roles: ['viewer'] }
    expect(await roles.can('orders.read')({ user: viewer, model, recordFilter })).toMatchObject({ kind: 'or' })
    expect(roles.holds(viewer, 'orders.read')).toBe(false)
    expect(roles.holds(owner.user, 'orders.read')).toBe(false)
  })

  it('keeps grant checks out of fields, creation and rules on other resources', async () => {
    const can = roles.can(approve)
    expect(await can({ user, model, recordFilter, holds: () => false })).toBe(false)
    expect(await can({ user, model, recordFilter, operation: 'create' })).toBe(false)
    expect(await can({ user, model: { ...model, name: 'other' }, recordFilter })).toBe(false)
    expect(await can({ user, model })).toBe(false)
  })
})
