import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { issueToken } from '@protobase/server'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildProject } from '../../packages/cli/src/config/build-project'
import { loadSourceConfig } from '../../packages/cli/src/config/source-config'
import { servedAdmin } from '../../packages/cli/src/project/served-admin'
import { openPostgresDatabase, postgresTemplateReady, statementTimeoutMs } from '../../test-support/postgres-database'
import { origin, secret } from '../auth/host-token-support'

const root = path.resolve(import.meta.dirname, '../..')
const cli = path.join(root, 'packages/cli/bin/protobase-source.mjs')

const roles = {
  admin: ['*'],
  sales: ['companies.*', 'people.*', 'tags.*', 'company_tags.*', 'countries.read', 'currencies.read', 'products.*', 'categories.*'],
}

const configText = (modules: string) => `
  import { defineConfig } from '@protobase/config'
  import { contacts, currencies, products } from '@protobase/modules'
  export default defineConfig({
    url: ${JSON.stringify(origin)}, secret: ${JSON.stringify(secret)}, statementTimeoutMs: ${statementTimeoutMs},
    auth: { mailer: false, roles: { sales: 'Sales' } },
    authenticate: { tenant: 'main' },
    modules: [${modules}],
  })
`

const projectWith = async (modules: string) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'protobase-business-modules-'))
  const scope = path.join(dir, 'node_modules/@protobase')
  await mkdir(scope, { recursive: true })
  await mkdir(path.join(dir, 'config'))
  for (const name of ['config', 'layout', 'modules', 'schema']) await symlink(path.join(root, 'packages', name), path.join(scope, name), 'dir')
  await writeFile(path.join(dir, 'package.json'), JSON.stringify({ type: 'module', dependencies: { '@protobase/modules': '0.1.0' } }))
  await writeFile(path.join(dir, 'config/roles.ts'), `import { defineRoles } from '@protobase/schema'\nexport const roles = defineRoles(${JSON.stringify(roles)})\n`)
  await writeFile(path.join(dir, 'config/index.ts'), 'export {}\n')
  await writeFile(path.join(dir, 'protobase.config.ts'), configText(modules))
  return { dir, remove: () => rm(dir, { recursive: true, force: true }) }
}

// An app's config loads from its sources, and its migrations are recorded and applied in two runs of the CLI.
const setupTimeoutMs = 60_000

const people = { sam: 'sales' }

const serve = async (modules: string) => {
  const database = await openPostgresDatabase('empty')
  const { dir, remove } = await projectWith(modules)
  const run = (...args: string[]) => promisify(execFile)(process.execPath, [cli, ...args], { cwd: dir, env: { ...process.env, DATABASE_URL: '' }, timeout: 30_000 })
  await run('migration')
  await run('migrate', database.url)
  for (const [id, role] of Object.entries(people)) {
    await database.exec(`insert into auth."user" (id, name, email, email_verified, role) values ('${id}', '${id}', '${id}@example.com', true, '${role}')`)
  }
  const project = await buildProject(await loadSourceConfig(dir, { command: 'serve', readOnly: true, fresh: true }), database)
  const { admin } = await servedAdmin(project, database.db)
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
  return { as, stop: async () => { admin.stopHolding(); await remove() } }
}

describe('a selection of business modules', () => {
  it('names the currencies module a catalog misses', async () => {
    const { dir, remove } = await projectWith('products()')
    try {
      const refusal = await loadSourceConfig(dir, { command: 'serve', readOnly: true }).then(() => '', (error: Error) => error.message)
      expect(refusal).toContain('@protobase/modules/products needs @protobase/modules/currencies * (missing): A product has a price in a currency.')
    } finally {
      await remove()
    }
  }, setupTimeoutMs)
})

describe.skipIf(!(await postgresTemplateReady('empty')))('contacts and products on Postgres', () => {
  let app: Awaited<ReturnType<typeof serve>>
  let sam: Awaited<ReturnType<typeof app.as>>
  beforeAll(async () => {
    app = await serve('contacts(), currencies(), products()')
    sam = await app.as('sam')
    return () => app.stop()
  }, setupTimeoutMs)

  const create = async (resource: string, body: object) => {
    const made = await sam(resource, body)
    expect(made.status, JSON.stringify(made.body)).toBe(201)
    return made.body
  }

  it('keeps a company with its people and tags, in a country of the ISO list', async () => {
    const company = await create('companies', { name: 'Acme', country_code: 'JP', city: 'Kyoto' })
    expect(company).toMatchObject({ organization_id: 'main', status: 'active' })
    await create('people', { company_id: company.id, first_name: 'Ann', last_name: 'Acme' })
    const tag = await create('tags', { name: 'VIP', color: '#7c3aed' })
    expect(await create('company_tags', { company_id: company.id, tag_id: tag.id })).toMatchObject({ added_by: 'sam' })
    expect((await sam(`people?filter=company_id=${company.id}`)).body.items).toMatchObject([{ first_name: 'Ann', user_id: null }])
    expect((await sam('companies', { name: 'Nowhere', country_code: 'XX', city: 'None' })).status).toBeGreaterThanOrEqual(400)
  })

  it('keeps products in a tree of categories, priced in a currency of the ISO list', async () => {
    const office = await create('categories', { name: 'Office', slug: 'office' })
    const paper = await create('categories', { name: 'Paper', slug: 'paper', parent_id: office.id })
    const product = await create('products', { category_id: paper.id, sku: 'A4', name: 'A4 paper', price: '5', currency_code: 'JPY' })
    expect(product).toMatchObject({ organization_id: 'main', price: '5.00', active: true })
    expect((await sam('products', { category_id: paper.id, sku: 'A4', name: 'Twice', price: '5', currency_code: 'JPY' })).status).toBe(409)
  })
})
