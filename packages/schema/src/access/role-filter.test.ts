import { describe, expect, it } from 'vitest'
import { f } from '../fields'
import { where } from './combine'
import { resource } from '../resource'
import { resolveAccess } from './resolve'
import { defineRoles } from './roles'
import type { AccessContext } from './types'

const invoices = resource('invoices')
  .table('invoices')
  .fields({ id: f.integer(), organization_id: f.text(), company_id: f.relation('companies'), contact_id: f.text(), status: f.text() })
  .primaryKey((r) => r.id)

const roles = defineRoles<'invoices'>({
  contact: [{ 'invoices.read': { filter: 'contact_id = @user.id AND status != "draft"' } }],
  member: [{ 'invoices.read': { filter: 'organization_id = @user.organization_id' } }],
  customer: [{ 'invoices.read': { filter: 'NOT related(company_id, people.company_id, (user_id = @user.id))' } }],
})

const readFilter = async (role: string, context: Partial<AccessContext> = {}) =>
  (await resolveAccess(invoices, { user: { id: 'u1', roles: [role] }, ...context }, { roles })).rowFilter.read

describe('role filters that name the caller', () => {
  it('compares a field with the id of the person and the organization they work in', async () => {
    expect(await readFilter('contact')).toMatchObject({ kind: 'and', args: [{ field: { name: 'contact_id' }, op: '=', value: { value: 'u1' } }, { field: { name: 'status' } }] })
    expect(await readFilter('member', { organization: { id: 'o1' } })).toMatchObject({ field: { name: 'organization_id' }, value: { value: 'o1' } })
  })

  it('holds for no record when there is no such person or organization', async () => {
    expect(await readFilter('member')).toMatchObject({ kind: 'or', args: [] })
    expect(await readFilter('contact', { user: { roles: ['contact'] } })).toMatchObject({ kind: 'and', args: [{ kind: 'or', args: [] }, {}] })
  })

  it('asks the server for the condition of a related() term, with the caller filled in', async () => {
    const asked: unknown[] = []
    const filter = await readFilter('customer', { relatedRecords: (term) => { asked.push(term); return where.eq('company_id', 7) } })
    expect(filter).toMatchObject({ kind: 'not', arg: { field: { name: 'company_id' }, value: { value: 7 } } })
    expect(asked).toMatchObject([{ resource: 'people', key: 'company_id', filter: { kind: 'compare', value: { value: 'u1' } } }])
    await expect(readFilter('customer')).rejects.toThrow('related() on "people" needs the server')
  })

  it('refuses related() where it cannot be answered', () => {
    const limit = (capability: string, filter: string) => () => defineRoles({ customer: [{ [capability]: { filter } }] } as never)
    expect(limit('invoices.create', 'related(company_id, people.company_id)')).toThrow('which a create cannot check')
    expect(limit('invoices.*', 'related(company_id, people.company_id)')).toThrow('limits "invoices.*" with related(), which a create cannot check')
    expect(limit('invoices.*', 'contact_id = @user.id')).not.toThrow()
    expect(limit('invoices.read', 'status = "sent" OR related(company_id, people.company_id, (id > 1), "id", 5)')).toThrow('with a page of related()')
  })
})
