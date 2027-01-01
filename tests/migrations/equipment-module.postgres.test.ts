import { beforeAll, describe, expect, it } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { ofMyCompanies, roles, serve, setupTimeoutMs } from './business-modules-support'

const customer = [
  { 'companies.read': { filter: ofMyCompanies('id') } },
  { 'equipment.read': { filter: ofMyCompanies('company_id') } },
  'equipment_jobs.read',
]

describe.skipIf(!(await postgresTemplateReady('empty')))('equipment on Postgres', () => {
  let app: Awaited<ReturnType<typeof serve>>
  let books: Awaited<ReturnType<typeof app.as>>
  beforeAll(async () => {
    app = await serve('contacts(), currencies(), products(), equipment()', { ...roles, customer })
    books = await app.as('books')
    return () => app.stop()
  }, setupTimeoutMs)

  const create = async (resource: string, body: object) => {
    const made = await books(resource, body)
    expect(made.status, JSON.stringify(made.body)).toBe(201)
    return made.body
  }

  it('keeps what is installed at a company with its jobs, and shows it to that company alone', async () => {
    const company = (name: string) => create('companies', { name, country_code: 'NL', city: 'Utrecht' })
    const mine = await company('Hill House')
    const other = await company('Mill House')
    await create('people', { company_id: mine.id, first_name: 'Ann', last_name: 'Hill', user_id: 'ann' })
    const category = await create('categories', { name: 'Boilers', slug: 'boilers' })
    const product = await create('products', { category_id: category.id, sku: 'B-24', name: 'Boiler 24', price: '900', currency_code: 'EUR' })

    const boiler = await create('equipment', { company_id: mine.id, address: '1 Hill Road', product_id: product.id, make: 'Acme', model: 'B24', serial_number: '00123', installed_on: '2026-12-01', warranty_until: '2028-12-01' })
    expect(boiler).toMatchObject({ organization_id: 'main', name: 'Acme B24 00123', serial_number: '00123' })
    const unread = await create('equipment', { company_id: other.id, make: 'Acme' })
    expect(unread).toMatchObject({ name: 'Acme', model: null, serial_number: null, installed_on: null, warranty_until: null, product_id: null })

    await create('equipment_jobs', { equipment_id: boiler.id, kind: 'installed', done_on: '2026-12-01' })
    const added = await books(`equipment/${boiler.id}:create`, { action: 'add_job', inputs: { kind: 'repaired', done_on: '2026-12-20', description: 'New pump', reference: 'WO-7' } })
    expect(added.status, JSON.stringify(added.body)).toBe(201)
    await create('equipment_jobs', { equipment_id: unread.id, kind: 'serviced', done_on: '2026-12-21' })
    const history = await books(`equipment_jobs?filter=equipment_id=${boiler.id}&order_by=done_on desc`)
    expect(history.body.items).toMatchObject([{ kind: 'repaired', recorded_by: 'books', reference: 'WO-7' }, { kind: 'installed' }])

    for (const filter of ['serial_number="00123"', 'warranty_until>="2028-01-01"', `product_id=${product.id}`, 'search("b24 0012")']) {
      expect((await books(`equipment?filter=${encodeURIComponent(filter)}`)).body.items, filter).toMatchObject([{ id: boiler.id }])
    }

    // The same serial number again is the same equipment, but another make numbers its own.
    expect((await books('equipment', { company_id: other.id, make: 'Acme', serial_number: '00123' })).status).toBe(409)
    await create('equipment', { company_id: other.id, make: 'Zenith', serial_number: '00123' })

    const ann = await app.as('ann')
    expect((await ann('equipment')).body.items).toMatchObject([{ id: boiler.id }])
    expect((await ann('equipment_jobs')).body.items.map((job: { equipment_id: string }) => job.equipment_id)).toEqual([boiler.id, boiler.id])
  })
})
