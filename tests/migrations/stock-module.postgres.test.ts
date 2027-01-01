import { sql } from 'kysely'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadSourceConfig } from '../../packages/cli/src/config/source-config'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { projectWith, rolesWithoutCompanies, serve, setupTimeoutMs } from './business-modules-support'

describe('stock without products', () => {
  it('names the module it counts, and how to add both', async () => {
    const { dir, remove } = await projectWith('stock()')
    try {
      const refusal = await loadSourceConfig(dir, { command: 'serve', readOnly: true }).then(() => '', (error: Error) => error.message)
      expect(refusal).toContain('@protobase/modules/stock needs @protobase/modules/products * (missing): Stock counts products. Use products({ stock: true })')
    } finally {
      await remove()
    }
  }, setupTimeoutMs)
})

describe.skipIf(!(await postgresTemplateReady('empty')))('stock on Postgres', () => {
  let app: Awaited<ReturnType<typeof serve>>
  let books: Awaited<ReturnType<typeof app.as>>
  let product: { id: string }
  let other: { id: string }
  beforeAll(async () => {
    app = await serve('currencies(), products({ stock: true })', rolesWithoutCompanies)
    books = await app.as('books')
    const category = await create('categories', { name: 'Pipes', slug: 'pipes' })
    const make = (sku: string) => create('products', { category_id: category.id, sku, name: sku, price: '5', currency_code: 'EUR' })
    product = await make('PIPE-15')
    other = await make('PIPE-22')
    return () => app.stop()
  }, setupTimeoutMs)

  const create = async (resource: string, body: object) => {
    const made = await books(resource, body)
    expect(made.status, JSON.stringify(made.body)).toBe(201)
    return made.body
  }
  let count = 0
  const bins = async () => {
    count += 1
    const warehouse = await create('warehouses', { code: `W${count}`, name: `Warehouse ${count}` })
    const bin = (code: string) => create('locations', { warehouse_id: warehouse.id, code })
    return { warehouse, a: await bin('A-01'), b: await bin('B-01') }
  }
  const levels = async (warehouse: { id: number }) => {
    const { body } = await books(`stock_levels?filter=warehouse_id=${warehouse.id}&order_by=product_id,location_id`)
    return body.items.map((level: { product_id: string; location_id: number; quantity: number }) => [level.product_id, level.location_id, level.quantity])
  }

  it('keeps the stock of a product per location in step with its moves', async () => {
    const { warehouse, a, b } = await bins()
    const receipt = await create('stock_moves', { product_id: product.id, location_id: a.id, kind: 'receipt', quantity: 10, reference: 'PO-1' })
    expect(receipt).toMatchObject({ organization_id: 'main', warehouse_id: warehouse.id, moved_by: 'books', moved_at: expect.any(String) })
    await create('stock_moves', { product_id: product.id, location_id: a.id, kind: 'issue', quantity: -3 })
    await create('stock_moves', { product_id: other.id, location_id: b.id, kind: 'receipt', quantity: 4 })
    expect(await levels(warehouse)).toEqual([[product.id, a.id, 7], [other.id, b.id, 4]])

    // A correction moves what it changed, to another location too, and a move taken back gives back what it took.
    expect((await books(`stock_moves/${receipt.id}`, { quantity: 12 }, 'PATCH')).status).toBe(200)
    expect(await levels(warehouse)).toEqual([[product.id, a.id, 9], [other.id, b.id, 4]])
    expect((await books(`stock_moves/${receipt.id}`, { location_id: b.id }, 'PATCH')).body).toMatchObject({ warehouse_id: warehouse.id })
    expect(await levels(warehouse)).toEqual([[product.id, a.id, -3], [product.id, b.id, 12], [other.id, b.id, 4]])
    expect((await books(`stock_moves/${receipt.id}`, undefined, 'DELETE')).status).toBe(204)
    expect(await levels(warehouse)).toEqual([[product.id, a.id, -3], [product.id, b.id, 0], [other.id, b.id, 4]])
  })

  it('follows a move to a location in another warehouse, and refuses a warehouse the location is not in', async () => {
    const [from, to] = [await bins(), await bins()]
    const move = await create('stock_moves', { product_id: product.id, warehouse_id: from.warehouse.id, location_id: from.a.id, kind: 'receipt', quantity: 5 })
    expect((await books(`stock_moves/${move.id}`, { location_id: to.a.id }, 'PATCH')).body).toMatchObject({ warehouse_id: to.warehouse.id })
    expect([await levels(from.warehouse), await levels(to.warehouse)]).toEqual([[[product.id, from.a.id, 0]], [[product.id, to.a.id, 5]]])
    const refused = await books('stock_moves', { product_id: product.id, warehouse_id: from.warehouse.id, location_id: to.a.id, kind: 'receipt', quantity: 5 })
    expect(refused.status).toBeGreaterThanOrEqual(400)
    expect(refused.status).toBeLessThan(500)
  })

  it("refuses a location that does not exist and another organization's alike, when the warehouse is left out", async () => {
    const { warehouse, a } = await bins()
    const { rows: [theirs] } = await sql<{ id: number }>`
      with warehouse as (insert into stock.warehouses (organization_id, code, name) values ('other', 'W', 'Theirs') returning id)
      insert into stock.locations (organization_id, warehouse_id, code) select 'other', id, 'A-01' from warehouse returning id`.execute(app.database.db)
    const move = await create('stock_moves', { product_id: product.id, location_id: a.id, kind: 'receipt', quantity: 5 })
    for (const location_id of [2147483647, theirs!.id]) {
      const made = await books('stock_moves', { product_id: product.id, location_id, kind: 'receipt', quantity: 5 })
      const changed = await books(`stock_moves/${move.id}`, { location_id }, 'PATCH')
      expect([made.status, changed.status], JSON.stringify([made.body, changed.body])).toEqual([409, 409])
      const refusal = { code: '23503', constraint: 'stock_moves_location_id_warehouse_id_organization_id_fkey' }
      await expect(sql`insert into stock.stock_moves (organization_id, product_id, location_id, kind, quantity) values ('main', ${product.id}, ${location_id}, 'receipt', 5)`.execute(app.database.db)).rejects.toMatchObject(refusal)
      await expect(sql`update stock.stock_moves set location_id = ${location_id} where id = ${move.id}`.execute(app.database.db)).rejects.toMatchObject(refusal)
    }
    expect(await levels(warehouse)).toEqual([[product.id, a.id, 5]])
  })

  it('counts the moves of one batch together, as both sides of a transfer', async () => {
    const { warehouse, a, b } = await bins()
    await create('stock_moves', { product_id: product.id, location_id: a.id, kind: 'receipt', quantity: 10 })
    const move = (location_id: number, quantity: number) => ({ op: 'create', resource: 'stock_moves', data: { product_id: product.id, location_id, kind: 'transfer', quantity, reference: 'TR-1' } })
    const batch = await books(':batchWrite', { ops: [move(a.id, -4), move(b.id, 4)] })
    expect(batch.status, JSON.stringify(batch.body)).toBe(200)
    expect(await levels(warehouse)).toEqual([[product.id, a.id, 6], [product.id, b.id, 4]])
  })

  it('corrects and takes back the largest quantities, whose change is wider than a level', async () => {
    const { warehouse, a } = await bins()
    const lowest = await create('stock_moves', { product_id: product.id, location_id: a.id, kind: 'issue', quantity: -2147483648 })
    expect((await books(`stock_moves/${lowest.id}`, { reference: 'LOST' }, 'PATCH')).status).toBe(200)
    expect(await levels(warehouse)).toEqual([[product.id, a.id, -2147483648]])
    expect((await books(`stock_moves/${lowest.id}`, undefined, 'DELETE')).status).toBe(204)
    expect(await levels(warehouse)).toEqual([[product.id, a.id, 0]])

    const count = await create('stock_moves', { product_id: product.id, location_id: a.id, kind: 'adjustment', quantity: -2000000000 })
    expect((await books(`stock_moves/${count.id}`, { quantity: 2000000000 }, 'PATCH')).status).toBe(200)
    expect(await levels(warehouse)).toEqual([[product.id, a.id, 2000000000]])
  })

  it('explains a quantity that goes the wrong way', async () => {
    const { a } = await bins()
    for (const [kind, quantity] of [['receipt', -1], ['issue', 1], ['adjustment', 0]] as const) {
      const refused = await books('stock_moves', { product_id: product.id, location_id: a.id, kind, quantity })
      expect(refused.status).toBe(400)
      expect(refused.body.errors).toMatchObject([{ field: 'quantity', code: 'stock_moves_quantity_sign' }])
    }
  })

  it('takes stock levels from the moves only, even for a role that may do anything', async () => {
    const { a } = await bins()
    const root = await app.as('root')
    expect((await root('stock_levels', { product_id: product.id, location_id: a.id, quantity: 99 })).status).toBe(403)
  })

  it('keeps a location in its warehouse once something moved there', async () => {
    const first = await bins()
    const second = await bins()
    expect((await books(`locations/${first.b.id}`, { warehouse_id: second.warehouse.id, code: 'C-01' }, 'PATCH')).status).toBe(200)
    await create('stock_moves', { product_id: product.id, location_id: first.a.id, kind: 'receipt', quantity: 1 })
    expect((await books(`locations/${first.a.id}`, { warehouse_id: second.warehouse.id, code: 'D-01' }, 'PATCH')).status).toBe(409)
  })
})
