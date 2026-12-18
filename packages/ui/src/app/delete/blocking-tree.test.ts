import { describe, expect, it, vi } from 'vitest'
import type { ResourcePermissions } from '@protobase/client'
import type { ResourceModel } from '@protobase/schema'
import { walkBlockingTree, type ListAll, type WalkInput } from './blocking-tree'

const model = (name: string, extra: Partial<ResourceModel> = {}) => ({ name, primaryKey: ['id'], fields: { id: { name: 'id', type: 'integer' } }, ...extra }) as unknown as ResourceModel
const resources = { companies: model('companies'), orders: model('orders'), lines: model('lines'), notes: model('notes'), categories: model('categories'), archived: model('archived', { softDelete: 'deleted_at' }) }
const may = (deleting = true): ResourcePermissions => ({ read: true, create: true, update: true, delete: deleting, conditional: [] })
const permissions = Object.fromEntries(Object.keys(resources).map((name) => [name, may()]))

// The tables' rows, and a list that answers a filter of `in(field, "1", "2")` terms joined by `or`, as the API does
const tables: Record<string, Array<Record<string, unknown>>> = {
  orders: [{ id: 10, company_id: 1 }, { id: 11, company_id: 1 }, { id: 12, company_id: 2 }],
  lines: [{ id: 100, order_id: 10 }, { id: 101, order_id: 11 }],
  notes: [{ id: 200, order_id: 10, line_id: 100 }],
  categories: [{ id: 1, parent_id: null }, { id: 2, parent_id: 1 }, { id: 3, parent_id: 2 }],
}
const terms = (filter: string) => [...filter.matchAll(/in\((\w+), ([^)]*)\)/g)].map(([, field, values]) => ({ field: field!, values: values!.split(',').map((value) => value.trim().replaceAll('"', '')) }))
const fakeList = (): ListAll => vi.fn(async (resource: string, filter: string) =>
  (tables[resource] ?? []).filter((row) => terms(filter).some(({ field, values }) => values.includes(String(row[field])))))

const walk = (input: Partial<WalkInput>) =>
  walkBlockingTree({ root: { resource: 'companies', key: '1' }, blockers: {}, resources, permissions, list: fakeList(), ...input })

describe('walkBlockingTree', () => {
  it('finds the records pointing at the record, and those pointing at them, each under the first it points at', async () => {
    const tree = await walk({ blockers: { companies: { pointing: [{ resource: 'orders', field: 'company_id' }] }, orders: { pointing: [{ resource: 'lines', field: 'order_id' }] } } })
    expect(tree).toEqual({
      kind: 'tree',
      records: [
        { id: 'orders/10', resource: 'orders', key: '10', parts: [10], parent: 'companies/1' },
        { id: 'orders/11', resource: 'orders', key: '11', parts: [11], parent: 'companies/1' },
        { id: 'lines/100', resource: 'lines', key: '100', parts: [100], parent: 'orders/10' },
        { id: 'lines/101', resource: 'lines', key: '101', parts: [101], parent: 'orders/11' },
      ],
      order: [['lines/100', 'lines/101'], ['orders/10', 'orders/11']],
    })
  })

  it('reads each resource once per level, by every field of it pointing at the level', async () => {
    const list = fakeList()
    const blockers = { companies: { pointing: [{ resource: 'orders', field: 'company_id' }] }, orders: { pointing: [{ resource: 'notes', field: 'order_id' }, { resource: 'lines', field: 'order_id' }] }, lines: { pointing: [{ resource: 'notes', field: 'line_id' }] } }
    await walk({ blockers, list })
    expect(list).toHaveBeenCalledWith('orders', 'in(company_id, "1")', ['id', 'company_id'])
    expect(list).toHaveBeenCalledWith('notes', 'in(order_id, "10", "11")', ['id', 'order_id'])
    expect(list).toHaveBeenCalledWith('notes', 'in(line_id, "100", "101")', ['id', 'line_id'])
    expect(list).toHaveBeenCalledTimes(4)
  })

  it('deletes a record only after every record pointing at it, however deep that one was found', async () => {
    // The note points at an order and at a line of it: found beside the lines, it still goes before them
    const blockers = { companies: { pointing: [{ resource: 'orders', field: 'company_id' }] }, orders: { pointing: [{ resource: 'lines', field: 'order_id' }, { resource: 'notes', field: 'order_id' }] }, lines: { pointing: [{ resource: 'notes', field: 'line_id' }] } }
    const tree = await walk({ blockers })
    expect(tree.kind === 'tree' && tree.order).toEqual([['lines/101', 'notes/200'], ['orders/11', 'lines/100'], ['orders/10']])
  })

  it('follows a resource pointing at itself down its tree', async () => {
    const tree = await walk({ root: { resource: 'categories', key: '1' }, blockers: { categories: { pointing: [{ resource: 'categories', field: 'parent_id' }] } } })
    expect(tree.kind === 'tree' && tree.order).toEqual([['categories/3'], ['categories/2']])
  })

  it('needs no request for a record nothing points at', async () => {
    const list = fakeList()
    expect(await walk({ list })).toEqual({ kind: 'tree', records: [], order: [] })
    expect(list).not.toHaveBeenCalled()
  })

  it('denies the delete when records point at it from where the user cannot follow them', async () => {
    expect(await walk({ blockers: { companies: { pointing: [], unseen: true } } })).toEqual({ kind: 'denied', reason: 'permission' })
  })

  it('denies the delete when the user may not delete records pointing at it, or the app does not show their resource', async () => {
    const blockers = { companies: { pointing: [{ resource: 'orders', field: 'company_id' }] } }
    expect(await walk({ blockers, permissions: { ...permissions, orders: may(false) } })).toEqual({ kind: 'denied', reason: 'permission' })
    expect(await walk({ blockers: { companies: { pointing: [{ resource: 'invoices', field: 'company_id' }] } } })).toEqual({ kind: 'denied', reason: 'permission' })
  })

  it('cannot delete records that only go to the trash, where they still point at it', async () => {
    expect(await walk({ blockers: { companies: { pointing: [{ resource: 'archived', field: 'company_id' }] } } })).toEqual({ kind: 'denied', reason: 'unsupported' })
  })
})
