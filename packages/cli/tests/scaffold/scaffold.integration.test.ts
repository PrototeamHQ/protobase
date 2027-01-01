import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { databaseReachable, testDatabaseUrl } from '../support/database'
import { runScaffold } from '../../src/scaffold/run'

const url = testDatabaseUrl()

const reachable = await databaseReachable(url)

describe.skipIf(!reachable)('scaffold against the ERP database', () => {
  let configDir: string
  const options = () => ({
    url,
    configDir,
    yes: true,
    dryRun: false,
    ui: ['names', 'list'] as ('names' | 'list')[],
    excludes: ['public', 'auth'],
  })
  const read = (...parts: string[]) => readFile(path.join(configDir, ...parts), 'utf8')
  const run = () => runScaffold(options(), () => {})

  beforeAll(async () => {
    configDir = await mkdtemp(path.join(tmpdir(), 'protobase-scaffold-'))
    await run()
  })

  afterAll(() => rm(configDir, { recursive: true, force: true }))

  // Two schemas have a table of this name, so each resource is named after its schema too.
  it.each([
    { schema: 'inventory', declared: "export const inventoryStockLevels = resource('inventory_stock_levels')" },
    { schema: 'stock', declared: "export const stockStockLevels = resource('stock_stock_levels')" },
  ])('declares the composite key of $schema.stock_levels', async ({ schema, declared }) => {
    const data = await read(`${schema}_stock_levels`, 'data.ts')
    expect(data).toContain(declared)
    expect(data).toContain('.primaryKey((r) => [r.product_id, r.location_id])')
  })

  it('maps sales.invoices.status to the Postgres enum values', async () => {
    expect(await read('invoices', 'data.ts')).toContain("status: f.enum(['draft', 'sent', 'paid', 'overdue'])")
  })

  it('maps legacy uppercase columns with .column()', async () => {
    expect(await read('emp_master', 'data.ts')).toContain("emp_name: f.text().column('EMP_NAME')")
  })

  it('registers every resource in config/index.ts', async () => {
    const index = await read('index.ts')
    expect(index).toContain("export { orders } from './orders/data'")
    expect(index).toContain("export { ordersView } from './orders/ui'")
    expect(index).toContain("export { orderLines } from './order_lines/data'")
    expect(index).toContain("export { orderLinesView } from './order_lines/ui'")
  })

  it("leaves out Protobase's auth store whatever the target names, and its job queue and record of migrations unless the target names them", async () => {
    const lines: string[] = []
    const plan = await runScaffold({ ...options(), excludes: ['public'], dryRun: true }, (text) => lines.push(text))
    expect(plan.skipped.map((each) => each.schema)).toEqual(['auth', 'jobs', 'migrations'])
    expect(plan.changes.filter((c) => /\/(account|jwks|session|user|job|queue)\//.test(c.path))).toEqual([])
    expect(lines).toContain("skipped schema auth, Protobase's auth store\n")
    for (const target of ['auth', 'auth.session']) {
      const auth = await runScaffold({ ...options(), target, excludes: [], dryRun: true }, () => {})
      expect(auth.changes).toEqual([])
    }
  })

  it('is a no-op when re-run', async () => {
    const plan = await run()
    expect(plan.changes).toEqual([])
  })

  it('keeps ignored columns ignored and hand edits intact, adding only missing columns', async () => {
    const file = path.join(configDir, 'orders', 'data.ts')
    const original = await readFile(file, 'utf8')
    const edited = original
      .replace('notes: f.text().optional(),', 'notes: null,')
      .replace("number: f.text().default('').filterable().sortable(),", 'number: f.text().regex(/^SO-/, "SO- prefix"),')
      .replace(/ {4}paid: .*\n/, '')
    await writeFile(file, edited)

    const plan = await run()
    expect(plan.changes.map((c) => path.basename(path.dirname(c.path)))).toEqual(['orders'])

    const after = await readFile(file, 'utf8')
    expect(after).toContain('notes: null,')
    expect(after).toContain('number: f.text().regex(/^SO-/, "SO- prefix"),')
    expect(after).toContain('paid: f.boolean().default(false)')
    expect(after.match(/notes/g)).toHaveLength(1)
    expect((await run()).changes).toEqual([])
  })

  it('reports drift for a declared type that no longer fits', async () => {
    const file = path.join(configDir, 'orders', 'data.ts')
    await writeFile(file, (await readFile(file, 'utf8')).replace('paid: f.boolean()', 'paid: f.integer()'))
    const plan = await run()
    expect(plan.drift).toEqual([
      expect.objectContaining({ resource: 'orders', field: 'paid', problem: 'declared integer, database is boolean' }),
    ])
  })
})
