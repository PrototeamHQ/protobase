import { describe, expect, it } from 'vitest'
import type { AnyField } from '../field'
import { f } from '../fields'
import { resource } from '../resource'
import { restrictModel } from '../access/restrict'
import { resolveAccess } from '../access/resolve'
import { withLookups } from './with-lookups'

const orders = (fields: Record<string, AnyField>) =>
  resource('orders')
    .table('orders')
    .fields({ id: f.integer().readOnly(), customer_id: f.relation('customers'), ...fields })
    .primaryKey((r) => r.id)

describe('lookup fields', () => {
  it('are kept apart from the columns, read-only and optional', () => {
    const model = orders({ customer_name: f.text().lookup({ via: 'customer_id', field: 'name' }).filterable() }).toModel()
    expect(model.fields).not.toHaveProperty('customer_name')
    expect(model.lookups!.customer_name).toMatchObject({ type: 'text', readOnly: true, nullable: true, filterable: true, lookup: { via: 'customer_id', field: 'name' } })
    expect(withLookups(model).fields.customer_name).toBe(model.lookups!.customer_name)
    expect(orders({}).toModel()).not.toHaveProperty('lookups')
  })

  it('go through a relation of their own resource unless another resource points at it', () => {
    expect(() => orders({ name: f.text().lookup({ via: 'missing', field: 'name' }) }).toModel()).toThrow('lookup field "name" goes through "missing", which is not a relation of orders')
    expect(() => orders({ name: f.text().lookup({ via: 'id', field: 'name' }) }).toModel()).toThrow('goes through "id", which is not a relation of orders')
    expect(orders({ shipment: f.text().lookup({ from: 'shipments', via: 'order_id', field: 'carrier' }) }).toModel().lookups!.shipment!.lookup).toEqual({ from: 'shipments', via: 'order_id', field: 'carrier' })
  })

  it('refuse what reads or writes a column of their own', () => {
    expect(() => orders({ name: f.text().column('customer_name').lookup({ via: 'customer_id', field: 'name' }) }).toModel()).toThrow('cannot have a column()')
    expect(() => orders({ name: f.text().default('x').lookup({ via: 'customer_id', field: 'name' }) }).toModel()).toThrow('cannot have a default')
    expect(() => orders({ name: f.text().sensitive().lookup({ via: 'customer_id', field: 'name' }) }).toModel()).toThrow('cannot be sensitive')
    expect(() => orders({ photo: f.file().lookup({ via: 'customer_id', field: 'photo' }) }).toModel()).toThrow('is file, which a lookup cannot show (not implemented)')
    const searched = resource('orders').table('orders')
      .fields({ id: f.integer(), customer_id: f.relation('customers'), name: f.text().lookup({ via: 'customer_id', field: 'name' }) })
      .primaryKey((r) => r.id)
      .search((r) => [r.name])
    expect(() => searched.toModel()).toThrow('lookup field "name" cannot be searched')
  })

  it('are read by the callers their own read rule lets, and restricted with the fields', async () => {
    const source = orders({
      customer_name: f.text().lookup({ via: 'customer_id', field: 'name' }),
      customer_email: f.text().lookup({ via: 'customer_id', field: 'email' }).access({ read: () => false }),
    })
    const access = await resolveAccess(source, { user: { id: 'u1', roles: [] } })
    expect(access.readableFields).toEqual(['id', 'customer_id', 'customer_name'])
    expect(access.writableFields.create).not.toContain('customer_name')
    expect(Object.keys(restrictModel(source.toModel(), access).lookups!)).toEqual(['customer_name'])
  })

  it('show a relation, the key of the record it points at', () => {
    expect(orders({ owner: f.relation('users').lookup({ via: 'customer_id', field: 'owner_id' }) }).toModel().lookups!.owner).toMatchObject({ type: 'relation', relation: { resource: 'users' } })
  })
})

describe('a lookup that picks one of many records', () => {
  const picked = (lookup: Partial<Parameters<AnyField['lookup']>[0]>, field: AnyField = f.relation('orders')) =>
    orders({ previous: field.lookup({ from: 'order_links', via: 'order_id', field: 'previous_id', ...lookup }) }).toModel()

  it('reads its filters with the record\'s own fields, and its order', () => {
    const model = picked({ through: 'customer_id', filter: "kind = 'reorder'", prefer: ['related(previous_id, orders.id, (customer_id = {{customer_id}}))'], sort: ['linked_at asc'] })
    expect(model.lookups!.previous!.lookup).toMatchObject({ through: 'customer_id', sort: ['linked_at asc'] })
  })

  it('reads another resource\'s records, from fields of one column of its own', () => {
    expect(() => orders({ x: f.text().lookup({ via: 'customer_id', field: 'name', sort: ['name asc'] }) }).toModel()).toThrow('has sort without from')
    expect(() => picked({ through: 'missing' })).toThrow('goes through "missing", which is not a field of one column of orders')
    expect(() => picked({ filter: 'customer_id = {{missing}}' })).toThrow('reads {{missing}}, which is not a field of one column of orders')
  })

  it('names what does not parse', () => {
    expect(() => picked({ filter: 'kind = ' })).toThrow('filter "kind = ": ')
    expect(() => picked({ prefer: ["kind = 'a' OR related(previous_id, orders.id)"] })).toThrow("prefer[0] \"kind = 'a' OR related(previous_id, orders.id)\": related() only works in a list's filter, ANDed with the rest")
    expect(() => picked({ sort: ['linked_at sideways'] })).toThrow('sort[0] "linked_at sideways"')
  })

  it('is neither filtered nor sorted by, yet, and is read at read time only', () => {
    expect(() => picked({ sort: ['id asc'] }, f.relation('orders').filterable())).toThrow('picks one of many records, so it cannot be filterable yet (not implemented)')
    expect(() => picked({ sort: ['id asc'], store: 'trigger' as never })).toThrow('has store "trigger"; only "read" is implemented')
    expect(picked({ sort: ['id asc'], store: 'read' }).lookups!.previous!.lookup!.store).toBe('read')
  })
})
