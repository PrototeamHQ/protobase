import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { issueToken, startJobs } from '@protobase/server'
import { Kysely } from 'kysely'
import { expect } from 'vitest'
import { buildProject } from '../../packages/cli/src/config/build-project'
import { loadSourceConfig } from '../../packages/cli/src/config/source-config'
import { servedAdmin } from '../../packages/cli/src/project/served-admin'
import { openPostgresDatabase, statementTimeoutMs } from '../../test-support/postgres-database'
import { watchStatements } from '../../test-support/query-plans'
import { origin, secret } from '../auth/host-token-support'

const root = path.resolve(import.meta.dirname, '../..')
const cli = path.join(root, 'packages/cli/bin/protobase-source.mjs')

// The roles a business with a customer portal writes: a contact of a company reads that company's invoices, not its drafts.
export const ofMyCompanies = (field: string) => `related(${field}, people.company_id, (user_id = @user.id))`
export const roles = {
  admin: ['*'],
  bookkeeper: ['companies.*', 'people.*', 'tags.*', 'company_tags.*', 'countries.read', 'currencies.read', 'products.*', 'categories.*', 'tax_rates.*', 'number_series.*', 'quotes.*', 'quote_lines.*', 'orders.*', 'order_lines.*', 'invoices.*', 'invoice_lines.*', 'warehouses.*', 'locations.*', 'stock_moves.*', 'stock_levels.*', 'employees.*', 'equipment.*', 'equipment_jobs.*', 'equipment_photos.*', 'form_templates.*', 'form_questions.*', 'form_guidance.*', 'form_documents.*', 'form_versions.*', 'form_submissions.*', 'form_answers.*', 'form_links.*'],
  customer: [
    { 'companies.read': { filter: ofMyCompanies('id') } },
    { 'invoices.read': { filter: `status != "draft" AND ${ofMyCompanies('company_id')}` } },
    'invoice_lines.read',
    'currencies.read',
  ],
  clerk: ['tags.read'],
  // Fills in forms, and reads none of what was filled in
  technician: ['form_submissions.create'],
}
/** The same roles for an app without companies, which the customer's are about. */
export const rolesWithoutCompanies = { ...roles, customer: [] }

const configText = (modules: string) => `
  import { defineConfig } from '@protobase/config'
  import { contacts, currencies, equipment, financials, forms, products, staff, stock } from '@protobase/modules'
  export default defineConfig({
    url: ${JSON.stringify(origin)}, secret: ${JSON.stringify(secret)}, statementTimeoutMs: ${statementTimeoutMs},
    auth: { mailer: false, roles: { bookkeeper: 'Bookkeeper', customer: 'Customer', clerk: 'Clerk', technician: 'Technician' } },
    authenticate: { tenant: 'main' },
    documents: { renderers: ['@protobase/documents/server'] },
    modules: [${modules}],
  })
`

export const projectWith = async (modules: string, appRoles: object = roles, config = 'export {}\n') => {
  const dir = await mkdtemp(path.join(tmpdir(), 'protobase-business-modules-'))
  const scope = path.join(dir, 'node_modules/@protobase')
  await mkdir(scope, { recursive: true })
  await mkdir(path.join(dir, 'config'))
  for (const name of ['config', 'documents', 'layout', 'modules', 'schema']) await symlink(path.join(root, 'packages', name), path.join(scope, name), 'dir')
  await writeFile(path.join(dir, 'package.json'), JSON.stringify({ type: 'module', dependencies: { '@protobase/modules': '0.1.0' } }))
  await writeFile(path.join(dir, 'config/roles.ts'), `import { defineRoles } from '@protobase/schema'\nexport const roles = defineRoles(${JSON.stringify(appRoles)})\n`)
  await writeFile(path.join(dir, 'config/index.ts'), config)
  await writeFile(path.join(dir, 'protobase.config.ts'), configText(modules))
  return { dir, remove: () => rm(dir, { recursive: true, force: true }) }
}

// An app's config loads from its sources, and its migrations are recorded and applied in two runs of the CLI.
export const setupTimeoutMs = 60_000

const people = { root: 'admin', books: 'bookkeeper', ann: 'customer', bob: 'customer', kim: 'clerk', tim: 'technician' }

export const serve = async (modules: string, appRoles?: object, config?: string) => {
  const database = await openPostgresDatabase('empty')
  const { dir, remove } = await projectWith(modules, appRoles, config)
  const run = (...args: string[]) => promisify(execFile)(process.execPath, [cli, ...args], { cwd: dir, env: { ...process.env, DATABASE_URL: '' }, timeout: 30_000 })
  await run('migration')
  await run('migrate', database.url)
  for (const [id, role] of Object.entries(people)) {
    await database.exec(`insert into auth."user" (id, name, email, email_verified, role) values ('${id}', '${id}', '${id}@example.com', true, '${role}')`)
  }
  const project = await buildProject(await loadSourceConfig(dir, { command: 'serve', readOnly: true, fresh: true }), database)
  // Every statement the app sends is kept, so a test can read the plan Postgres makes for it
  const statements = watchStatements(database)
  const { admin } = await servedAdmin(project, new Kysely({ dialect: statements.dialect }))
  // Sending an invoice enqueues its overdue check. No worker runs it, so a sent invoice stays sent.
  const declared = [...project.jobs, ...admin.jobs]
  const jobs = declared.length > 0 ? await startJobs({ db: database.db, jobs: declared, work: false, onError: (error) => { throw error } }) : undefined
  const tokenOf = async (id: keyof typeof people) => (await issueToken(project.auth!, { email: `${id}@example.com`, role: people[id] })).token
  // A request to any address of the app, as a person or, without one, a visitor
  const request = async (address: string, { as: id, body, raw, type = 'application/json', headers }: { as?: keyof typeof people; body?: object; raw?: BodyInit; type?: string; headers?: Record<string, string> } = {}) =>
    admin.request(`${origin}${address}`, {
      method: body || raw ? 'POST' : 'GET',
      headers: { ...headers, 'content-type': type, host: new URL(origin).host, ...(id && { authorization: `Bearer ${await tokenOf(id)}` }) },
      ...(raw ? { body: raw } : body && { body: JSON.stringify(body) }),
    })
  const as = async (id: keyof typeof people) => {
    const token = await tokenOf(id)
    return async (route: string, body?: object, method = body ? 'POST' : 'GET') => {
      const response = await admin.request(`${origin}/api/v1${route.startsWith(':') ? '' : '/'}${route}`, {
        method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', host: new URL(origin).host, ...(method === 'PATCH' && { 'if-match': '*' }) },
        ...(body && { body: JSON.stringify(body) }),
      })
      const bytes = new Uint8Array(await response.arrayBuffer())
      const text = new TextDecoder().decode(bytes)
      return { status: response.status, bytes, body: response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text }
    }
  }
  return { as, request, database, statements, stop: async () => { await jobs?.stop(); admin.stopHolding(); await remove() } }
}
