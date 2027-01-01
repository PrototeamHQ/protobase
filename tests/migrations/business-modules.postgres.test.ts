import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { issueToken, startJobs } from '@protobase/server'
import { sql } from 'kysely'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildProject } from '../../packages/cli/src/config/build-project'
import { loadSourceConfig } from '../../packages/cli/src/config/source-config'
import { servedAdmin } from '../../packages/cli/src/project/served-admin'
import { openPostgresDatabase, postgresTemplateReady, statementTimeoutMs } from '../../test-support/postgres-database'
import { origin, secret } from '../auth/host-token-support'

const root = path.resolve(import.meta.dirname, '../..')
const cli = path.join(root, 'packages/cli/bin/protobase-source.mjs')

// The roles a business with a customer portal writes: a contact of a company reads that company's invoices, not its drafts.
const ofMyCompanies = (field: string) => `related(${field}, people.company_id, (user_id = @user.id))`
const roles = {
  admin: ['*'],
  bookkeeper: ['companies.*', 'people.*', 'tags.*', 'company_tags.*', 'countries.read', 'currencies.read', 'products.*', 'categories.*', 'tax_rates.*', 'number_series.*', 'invoices.*', 'invoice_lines.*'],
  customer: [
    { 'companies.read': { filter: ofMyCompanies('id') } },
    { 'invoices.read': { filter: `status != "draft" AND ${ofMyCompanies('company_id')}` } },
    'invoice_lines.read',
    'currencies.read',
  ],
  clerk: ['tags.read'],
}

const configText = (modules: string) => `
  import { defineConfig } from '@protobase/config'
  import { contacts, currencies, financials, products } from '@protobase/modules'
  export default defineConfig({
    url: ${JSON.stringify(origin)}, secret: ${JSON.stringify(secret)}, statementTimeoutMs: ${statementTimeoutMs},
    auth: { mailer: false, roles: { bookkeeper: 'Bookkeeper', customer: 'Customer', clerk: 'Clerk' } },
    authenticate: { tenant: 'main' },
    documents: { renderers: ['@protobase/documents/server'] },
    modules: [${modules}],
  })
`

const projectWith = async (modules: string, appRoles: object = roles) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'protobase-business-modules-'))
  const scope = path.join(dir, 'node_modules/@protobase')
  await mkdir(scope, { recursive: true })
  await mkdir(path.join(dir, 'config'))
  for (const name of ['config', 'documents', 'layout', 'modules', 'schema']) await symlink(path.join(root, 'packages', name), path.join(scope, name), 'dir')
  await writeFile(path.join(dir, 'package.json'), JSON.stringify({ type: 'module', dependencies: { '@protobase/modules': '0.1.0' } }))
  await writeFile(path.join(dir, 'config/roles.ts'), `import { defineRoles } from '@protobase/schema'\nexport const roles = defineRoles(${JSON.stringify(appRoles)})\n`)
  await writeFile(path.join(dir, 'config/index.ts'), 'export {}\n')
  await writeFile(path.join(dir, 'protobase.config.ts'), configText(modules))
  return { dir, remove: () => rm(dir, { recursive: true, force: true }) }
}

const tables = { people: 'crm.people', company_tags: 'crm.company_tags', categories: 'catalog.categories', products: 'catalog.products', invoices: 'sales.invoices', invoice_lines: 'sales.invoice_lines' }

// An app's config loads from its sources, and its migrations are recorded and applied in two runs of the CLI.
const setupTimeoutMs = 60_000

const people = { root: 'admin', books: 'bookkeeper', ann: 'customer', bob: 'customer', kim: 'clerk' }

const serve = async (modules: string, appRoles?: object) => {
  const database = await openPostgresDatabase('empty')
  const { dir, remove } = await projectWith(modules, appRoles)
  const run = (...args: string[]) => promisify(execFile)(process.execPath, [cli, ...args], { cwd: dir, env: { ...process.env, DATABASE_URL: '' }, timeout: 30_000 })
  await run('migration')
  await run('migrate', database.url)
  for (const [id, role] of Object.entries(people)) {
    await database.exec(`insert into auth."user" (id, name, email, email_verified, role) values ('${id}', '${id}', '${id}@example.com', true, '${role}')`)
  }
  const project = await buildProject(await loadSourceConfig(dir, { command: 'serve', readOnly: true, fresh: true }), database)
  const { admin } = await servedAdmin(project, database.db)
  // Sending an invoice enqueues its overdue check. No worker runs it, so a sent invoice stays sent.
  const declared = [...project.jobs, ...admin.jobs]
  const jobs = declared.length > 0 ? await startJobs({ db: database.db, jobs: declared, work: false, onError: (error) => { throw error } }) : undefined
  const as = async (id: keyof typeof people) => {
    const { token } = await issueToken(project.auth!, { email: `${id}@example.com`, role: people[id] })
    return async (route: string, body?: object, method = body ? 'POST' : 'GET') => {
      const response = await admin.request(`${origin}/api/v1/${route}`, {
        method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', host: new URL(origin).host, ...(method === 'PATCH' && { 'if-match': '*' }) },
        ...(body && { body: JSON.stringify(body) }),
      })
      const text = await response.text()
      return { status: response.status, body: response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text }
    }
  }
  return { as, database, stop: async () => { await jobs?.stop(); admin.stopHolding(); await remove() } }
}

describe('a selection of business modules', () => {
  it('names the currencies module a catalog misses', async () => {
    const { dir, remove } = await projectWith('products()')
    try {
      const refusal = await loadSourceConfig(dir, { command: 'serve', readOnly: true }).then(() => '', (error: Error) => error.message)
      expect(refusal).toContain('@protobase/modules/products needs @protobase/modules/currencies * (missing): A product has a price in a currency')
    } finally {
      await remove()
    }
  }, setupTimeoutMs)

  it('names every module the invoices miss, and what to do without', async () => {
    const { dir, remove } = await projectWith('financials({ invoices: true, taxes: false })')
    try {
      const refusal = await loadSourceConfig(dir, { command: 'serve', readOnly: true }).then(() => '', (error: Error) => error.message)
      expect(refusal).toContain('@protobase/modules/invoices needs @protobase/modules/contacts')
      expect(refusal).toContain('@protobase/modules/invoices needs @protobase/modules/taxes')
      expect(refusal).toContain('@protobase/modules/invoice_products needs @protobase/modules/products * (missing): An invoice line names the product it bills. Pass invoice_products: false')
    } finally {
      await remove()
    }
  }, setupTimeoutMs)
})

describe.skipIf(!(await postgresTemplateReady('empty')))('contacts, products and financials on Postgres', () => {
  let app: Awaited<ReturnType<typeof serve>>
  let books: Awaited<ReturnType<typeof app.as>>
  beforeAll(async () => {
    app = await serve('contacts(), products(), financials({ invoices: true })')
    books = await app.as('books')
    return () => app.stop()
  }, setupTimeoutMs)

  const create = async (resource: string, body: object) => {
    const made = await books(resource, body)
    expect(made.status, JSON.stringify(made.body)).toBe(201)
    return made.body
  }
  const company = (name: string) => create('companies', { name, country_code: 'NL', city: 'Utrecht' })
  const invoice = (companyId: string, values: object = {}) => create('invoices', { company_id: companyId, issued_at: '2026-10-01', due_at: '2026-10-31', currency_code: 'EUR', ...values })

  it('keeps a company with its people and tags, in a country of the ISO list', async () => {
    const company = await create('companies', { name: 'Acme', country_code: 'JP', city: 'Kyoto' })
    expect(company).toMatchObject({ organization_id: 'main', status: 'active' })
    await create('people', { company_id: company.id, first_name: 'Ann', last_name: 'Acme' })
    const tag = await create('tags', { name: 'VIP', color: '#7c3aed' })
    expect(await create('company_tags', { company_id: company.id, tag_id: tag.id })).toMatchObject({ added_by: 'books' })
    expect((await books(`people?filter=company_id=${company.id}`)).body.items).toMatchObject([{ first_name: 'Ann', user_id: null }])
    expect((await books('companies', { name: 'Nowhere', country_code: 'XX', city: 'None' })).status).toBeGreaterThanOrEqual(400)
  })

  it('keeps products in a tree of categories, priced in a currency of the ISO list', async () => {
    const office = await create('categories', { name: 'Office', slug: 'office' })
    const paper = await create('categories', { name: 'Paper', slug: 'paper', parent_id: office.id })
    const product = await create('products', { category_id: paper.id, sku: 'A4', name: 'A4 paper', price: '5', currency_code: 'JPY' })
    expect(product).toMatchObject({ organization_id: 'main', price: '5.00', active: true })
    expect((await books('products', { category_id: paper.id, sku: 'A4', name: 'Twice', price: '5', currency_code: 'JPY' })).status).toBe(409)
  })

  it('numbers invoices per year, takes the default tax rate and keeps totals in step with the lines', async () => {
    const standard = await create('tax_rates', { name: 'Standard', rate: '21', is_default: true })
    const low = await create('tax_rates', { name: 'Low', rate: '9' })
    const { id } = await company('Acme')
    const first = await invoice(id)
    expect(first).toMatchObject({ number: 'INV-2026-000001', tax_rate_id: standard.id, vat_rate: '21.00', total: '0.00' })
    expect(await invoice(id)).toMatchObject({ number: 'INV-2026-000002' })
    expect(await invoice(id, { issued_at: '2027-01-02' })).toMatchObject({ number: 'INV-2027-000001' })
    expect(await invoice(id, { number: 'OLD-7' })).toMatchObject({ number: 'OLD-7' })

    const category = await create('categories', { name: 'Toner', slug: 'toner' })
    const product = await create('products', { category_id: category.id, sku: 'T1', name: 'Toner', price: '5', currency_code: 'EUR' })
    await create('invoice_lines', { invoice_id: first.id, position: 1, product_id: product.id, description: 'Toner', quantity: 20, unit_price: '5' })
    expect((await books(`invoices/${first.id}`)).body).toMatchObject({ subtotal: '100.00', vat: '21.00', total: '121.00' })

    expect((await books(`invoices/${first.id}`, { tax_rate_id: low.id }, 'PATCH')).body).toMatchObject({ vat_rate: '9.00', total: '109.00' })
    expect((await books(`invoices/${first.id}`, { vat_rate: '10' }, 'PATCH')).body).toMatchObject({ tax_rate_id: null, total: '110.00' })
    // A rate that changes later leaves the invoices made with it alone
    await books(`tax_rates/${standard.id}`, { rate: '22' }, 'PATCH')
    expect((await books('invoices?filter=number="INV-2026-000002"')).body.items).toMatchObject([{ vat_rate: '21.00' }])
  })

  it('keeps a number and a VAT rate that make sense', async () => {
    const { id } = await company('Echo')
    const numbered = await invoice(id, { number: '   ' })
    expect(numbered.number).toMatch(/^INV-2026-\d{6}$/)
    for (const values of [{ number: '' }, { number: '   ' }, { vat_rate: '-21' }]) expect((await books(`invoices/${numbered.id}`, values, 'PATCH')).status, JSON.stringify(values)).toBe(400)
    expect((await books('invoices', { company_id: id, issued_at: '2026-10-01', due_at: '2026-10-31', currency_code: 'EUR', vat_rate: '-21' })).status).toBe(400)
    expect((await books(`invoices/${numbered.id}`)).body).toMatchObject({ number: numbered.number, vat_rate: numbered.vat_rate })
  })

  it('takes no number for an invoice that is refused, and continues a series numbered elsewhere', async () => {
    const { id } = await company('Bolt')
    const [series] = (await books('number_series?filter=name="invoices"&order_by=id')).body.items
    expect((await books(`number_series/${series.id}`, { prefix: 'F', digits: 4, last_number: 9998 }, 'PATCH')).status).toBe(200)
    expect((await books('invoices', { company_id: id, issued_at: '2026-10-01', due_at: '2026-10-31', currency_code: 'XXX' })).status).toBeGreaterThanOrEqual(400)
    expect(await invoice(id)).toMatchObject({ number: 'F2026-9999' })
    expect(await invoice(id)).toMatchObject({ number: 'F2026-10000' })
  })

  it("shows a customer the invoices of their companies and the lines on them, no drafts and nobody else's", async () => {
    const [mine, theirs] = [await company('Crow'), await company('Dune')]
    await create('people', { company_id: mine.id, first_name: 'Ann', last_name: 'Crow', user_id: 'ann' })
    await create('people', { company_id: theirs.id, first_name: 'Bob', last_name: 'Dune', user_id: 'bob' })
    const sent = await invoice(mine.id, { status: 'sent' })
    const draft = await invoice(mine.id)
    const other = await invoice(theirs.id, { status: 'sent' })
    for (const { id } of [sent, draft, other]) await create('invoice_lines', { invoice_id: id, position: 1, description: 'Work', quantity: 1, unit_price: '10' })

    const ann = await app.as('ann')
    expect((await ann('invoices')).body.items.map((item: { id: string }) => item.id)).toEqual([sent.id])
    expect((await ann('invoice_lines')).body.items.map((item: { invoice_id: string }) => item.invoice_id)).toEqual([sent.id])
    expect((await ann('companies')).body.items.map((item: { name: string }) => item.name)).toEqual(['Crow'])
    for (const { id } of [draft, other]) expect((await ann(`invoices/${id}`)).status).toBe(404)
    expect((await ann('people')).status).toBe(404)
    expect((await ann(`invoices/${sent.id}`, { status: 'paid' }, 'PATCH')).status).toBe(403)
    const pdf = await ann(`invoices/${sent.id}/pdf`)
    expect([pdf.status, pdf.body.slice(0, 5)]).toEqual([200, '%PDF-'])
    expect((await ann(`invoices/${draft.id}/pdf`)).status).toBe(404)
    expect((await (await app.as('bob'))('invoices')).body.items.map((item: { id: string }) => item.id)).toEqual([other.id])
  })

  it('leaves the shared lists of countries and currencies to an admin', async () => {
    const root = await app.as('root')
    for (const [list, code] of [['countries', 'NL'], ['currencies', 'EUR']] as const) {
      const before = (await books(`${list}/${code}`)).body
      expect((await books(list, { ...before, code: 'ZZZ' })).status).toBe(403)
      expect((await books(`${list}/${code}`, { name: 'Renamed' }, 'PATCH')).status).toBe(403)
      expect((await books(`${list}/${code}`, undefined, 'DELETE')).status).toBe(403)
      expect((await books(`${list}/${code}`)).body).toEqual(before)
      expect((await root(`${list}/${code}`, { name: before.name }, 'PATCH')).status).toBe(200)
    }
  })

  it('opens nothing to a role that does not name it', async () => {
    const kim = await app.as('kim')
    expect((await kim('tags')).status).toBe(200)
    for (const resource of ['companies', 'people', 'company_tags', 'countries', 'currencies', 'products', 'categories', 'tax_rates', 'number_series', 'invoices', 'invoice_lines']) expect((await kim(resource)).status, resource).toBe(404)
    expect((await kim('tags', { name: 'Mine', color: '#000000' })).status).toBe(403)
  })

  it("refuses a reference to another organization's record, in the API and in the database", async () => {
    const { rows: [theirs] } = await sql<{ company: string; tag: number; category: number; tax_rate: number }>`
      with company as (insert into crm.companies (organization_id, name, country_code, city) values ('other', 'Theirs', 'NL', 'Utrecht') returning id),
        tag as (insert into crm.tags (organization_id, name, color) values ('other', 'Theirs', '#000000') returning id),
        category as (insert into catalog.categories (organization_id, name, slug) values ('other', 'Theirs', 'theirs') returning id),
        tax_rate as (insert into core.tax_rates (organization_id, name, rate) values ('other', 'Theirs', 5) returning id)
      select company.id as company, tag.id as tag, category.id as category, tax_rate.id as tax_rate from company, tag, category, tax_rate`.execute(app.database.db)
    const { rows: [sold] } = await sql<{ product: string; invoice: string }>`
      with product as (insert into catalog.products (organization_id, category_id, sku, name, price, currency_code) values ('other', ${theirs!.category}, 'T', 'Theirs', 5, 'EUR') returning id),
        invoice as (insert into sales.invoices (organization_id, company_id, issued_at, due_at, currency_code) values ('other', ${theirs!.company}, '2026-10-01', '2026-10-31', 'EUR') returning id)
      select product.id as product, invoice.id as invoice from product, invoice`.execute(app.database.db)
    const mine = await create('companies', { name: 'Mine', country_code: 'NL', city: 'Utrecht' })
    const bill = { issued_at: '2026-10-01', due_at: '2026-10-31', currency_code: 'EUR' }
    const line = { position: 1, description: 'Work', quantity: 1, unit_price: '10' }
    const myInvoice = await invoice(mine.id)
    const product = { sku: 'X', name: 'X', price: '5', currency_code: 'EUR' }
    for (const [resource, body, status = 409] of [
      ['people', { company_id: theirs!.company, first_name: 'Eve', last_name: 'Other' }],
      ['company_tags', { company_id: mine.id, tag_id: theirs!.tag }],
      ['categories', { name: 'Under', slug: 'under', parent_id: theirs!.category }],
      ['products', { ...product, category_id: theirs!.category }],
      ['invoices', { ...bill, company_id: theirs!.company }],
      ['invoices', { ...bill, company_id: mine.id, tax_rate_id: theirs!.tax_rate }],
      ['invoice_lines', { ...line, invoice_id: myInvoice.id, product_id: sold!.product }],
      ['invoice_lines', { ...line, invoice_id: sold!.invoice }, 403],
    ] as [keyof typeof tables, object, number?][]) {
      expect((await books(resource, body)).status, resource).toBe(status)
      const row = { organization_id: 'main', ...body }
      await expect(sql`insert into ${sql.table(tables[resource])} (${sql.join(Object.keys(row).map((name) => sql.ref(name)))}) values (${sql.join(Object.values(row))})`.execute(app.database.db), resource).rejects.toMatchObject({ code: '23503' })
    }
  })
})

describe.skipIf(!(await postgresTemplateReady('empty')))('contacts alone', () => {
  it('needs no other module', async () => {
    const app = await serve('contacts()', { admin: roles.admin, bookkeeper: roles.bookkeeper })
    try {
      const books = await app.as('books')
      expect((await books('companies', { name: 'Acme', country_code: 'NL', city: 'Utrecht' })).status).toBe(201)
      expect((await books('products')).status).toBe(404)
    } finally {
      await app.stop()
    }
  }, setupTimeoutMs)
})

describe.skipIf(!(await postgresTemplateReady('empty')))('invoices without products, in one currency', () => {
  it('writes the currency itself and refuses another', async () => {
    const app = await serve("contacts(), financials({ invoices: { currency: 'EUR' }, invoice_products: false, invoice_pdf: false })")
    try {
      const books = await app.as('books')
      const { body: company } = await books('companies', { name: 'Acme', country_code: 'NL', city: 'Utrecht' })
      const values = { company_id: company.id, issued_at: '2026-10-01', due_at: '2026-10-31' }
      // Without a tax rate an invoice charges no VAT
      expect((await books('invoices', values)).body).toMatchObject({ currency_code: 'EUR', vat_rate: null, vat: '0.00' })
      expect((await books('invoices', { ...values, currency_code: 'USD' })).status).toBe(400)
      expect((await books('products')).status).toBe(404)
    } finally {
      await app.stop()
    }
  }, setupTimeoutMs)
})
