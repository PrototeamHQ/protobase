import { describe, expect, it } from 'vitest'
import { f } from '../fields'
import { resource } from '../resource'
import { resolveAccess } from './resolve'
import { defineRoles } from './roles'

const tickets = (read?: (ctx: { user?: { roles?: readonly string[] } }) => boolean | string) => {
  const model = resource('tickets')
    .table('tickets')
    .fields({ id: f.integer(), organization_id: f.text(), subject: f.text(), status: f.text() })
    .primaryKey((r) => r.id)
    .tenant((r) => r.organization_id)
  return read ? model.access({ read }) : model
}
const products = resource('products').table('products').fields({ id: f.integer(), name: f.text() }).primaryKey((r) => r.id)

const roles = defineRoles<'tickets' | 'products'>({
  admin: ['*'],
  reader: ['*.read', 'tickets.*', 'tickets.read.*'],
  support: ['tickets.read.all_organizations', 'tickets.update', 'products.read', 'products.update'],
  triage: ['tickets.read', { 'tickets.read.all_organizations': { fields: ['organization_id', 'subject'], filter: 'status = "open"' } }],
})
const as = (...names: string[]) => ({ user: { id: 'u1', roles: names } })
const everywhere = (role: string, source: Parameters<typeof resolveAccess>[0] = tickets()) => resolveAccess(source, as(role), { roles, everyOrganization: true })
const writes = { create: false, update: false, delete: false }

describe('<resource>.read.all_organizations', () => {
  it('is granted for one named resource, to read', () => {
    for (const capability of ['*.read.all_organizations', 'tickets.*.all_organizations', 'tickets.update.all_organizations', 'tickets.delete.all_organizations']) {
      expect(() => defineRoles({ x: [capability as never] }), capability).toThrow('granted for one named resource')
    }
    expect(() => defineRoles({ anonymous: [{ 'tickets.read.all_organizations': ['subject'] }] })).toThrow('owns no rows')
  })

  it('reads the organization a request works in, as the plain capability does', async () => {
    expect(roles.has({ roles: ['support'] }, 'tickets.read')).toBe(true)
    expect(roles.holds({ roles: ['support'] }, 'tickets.read')).toBe(true)
    expect(roles.holds({ roles: ['support'] }, 'tickets.*')).toBe(false)
    expect((await resolveAccess(tickets(), as('support'), { roles })).operations).toEqual({ read: true, list: true, create: false, update: true, delete: false })
  })

  it('is held by its name alone, never through a wildcard, and is not asked for', () => {
    expect(roles.holds({ roles: ['support'] }, 'tickets.read.all_organizations')).toBe(true)
    for (const role of ['admin', 'reader']) expect(roles.holds({ roles: [role] }, 'tickets.read.all_organizations')).toBe(false)
    // @ts-expect-error a grant the server applies, not a capability to check
    expect(() => roles.can('tickets.read.all_organizations')).toThrow('granted to a role, not asked for')
  })
})

describe('resolveAccess of a read of every organization', () => {
  it('opens a resource with a tenant to a role that names it alone, and writes nothing', async () => {
    expect((await everywhere('support')).operations).toEqual({ read: true, list: true, ...writes })
    expect((await everywhere('support')).writableFields).toEqual({ create: [], update: [] })
    for (const role of ['admin', 'reader']) expect((await everywhere(role)).operations, role).toEqual({ read: false, list: false, ...writes })
  })

  it('reads a resource without a tenant as before, and writes nothing there either', async () => {
    expect((await everywhere('support', products)).operations).toEqual({ read: true, list: true, ...writes })
    expect((await everywhere('triage', products)).operations.read).toBe(false)
  })

  it("keeps to the grant's own fields and filter, whatever else the role reads", async () => {
    const access = await everywhere('triage')
    expect(access.readableFields).toEqual(['organization_id', 'subject'])
    expect(access.rowFilter.read).toMatchObject({ kind: 'compare', field: { name: 'status' } })
    expect((await resolveAccess(tickets(), as('triage'), { roles })).rowFilter.read).toBeUndefined()
  })

  it("asks the grant beside the resource's own rule and defaultAccess, which open nothing alone", async () => {
    expect((await everywhere('admin', tickets(() => true))).operations.read).toBe(false)
    expect((await resolveAccess(tickets(), as('admin'), { roles, defaultAccess: 'allow', everyOrganization: true })).operations.read).toBe(false)
    expect((await resolveAccess(tickets(), as('admin'), { everyOrganization: true })).operations.read).toBe(false)
    expect((await everywhere('support', tickets(() => false))).operations.read).toBe(false)
    expect((await everywhere('support', tickets(() => 'status = "open"'))).rowFilter.read).toMatchObject({ kind: 'compare' })
  })
})
