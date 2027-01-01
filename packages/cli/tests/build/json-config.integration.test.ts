import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { bin, root, run } from '../support/auth-project'
import { databaseReachable, testDatabaseUrl } from '../support/database'
import { createErpDatabase, sendPastDueInvoice, serveOnFreePort, signIn, stopProcess } from '../support/serve-process'

const url = testDatabaseUrl()
const reachable = await databaseReachable(url)
const erpDir = path.join(root, 'tests/apps/erp')

// The CLI's subprocesses start slowly on a busy machine.
const timeout = 120_000

// The ERP with its config as protobase.config.json (tests/fixtures/erp-json): a copy of the ERP's own code, which the
// conventions find, inside the ERP so it resolves the ERP's packages, with the JSON config in place of the TypeScript.
// JSON cannot hold the modules, which are code, so an extension selects them. The JSON declares a job and a write hook
// of its own.
const declared = { jobs: { 'welcome-lead': { arguments: { companyId: 'bigint' } } }, writeHooks: ['welcome-leads'] }
const jobFile = `import { sql } from 'kysely'
export default async ({ companyId }, { db }) => {
  await sql\`update crm.companies set status = 'active' where id = \${companyId} and status = 'lead'\`.execute(db)
}
`
const hookFile = `import { enqueueJob } from '@protobase/server'
export default async (event, trx) => {
  if (event.resource.name === 'companies' && event.operation === 'create') await enqueueJob(trx, 'welcome-lead', { companyId: String(event.after.id) })
}
`

// A lead made through the API, whose status the declared job changes: resolves with the status it ends with.
const createLead = async (base: string, token: string) => {
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' }
  const made = await fetch(`${base}/api/v1/companies`, { method: 'POST', headers, body: JSON.stringify({ name: 'New Lead', country_code: 'NL', city: 'Utrecht', status: 'lead' }) })
  if (made.status !== 201) throw new Error(`creating the lead answered ${made.status}: ${await made.text()}`)
  const { id } = await made.json()
  for (let tries = 0; tries < 100; tries++) {
    const { status } = await (await fetch(`${base}/api/v1/companies/${id}`, { headers })).json()
    if (status !== 'lead') return status as string
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return 'lead'
}

describe.skipIf(!reachable)('a project with protobase.config.json', () => {
  const projectDir = path.join(erpDir, `.json-config-${randomBytes(4).toString('hex')}`)
  const email = 'json-config@example.com'
  const password = 'a-long-test-password'
  let store: Awaited<ReturnType<typeof createErpDatabase>>
  let child: ChildProcess | undefined

  beforeAll(async () => {
    const skipped = new Set(['node_modules', 'dist', 'protobase.config.ts'])
    for (const entry of await readdir(erpDir)) {
      if (!skipped.has(entry) && !entry.startsWith('.')) await cp(path.join(erpDir, entry), path.join(projectDir, entry), { recursive: true })
    }
    const config = JSON.parse(await readFile(path.join(root, 'packages/cli/tests/fixtures/erp-json/protobase.config.json'), 'utf8'))
    await writeFile(path.join(projectDir, 'protobase.config.json'), JSON.stringify({ ...config, ...declared }))
    for (const [file, text] of [['jobs/welcome-lead.ts', jobFile], ['hooks/welcome-leads.ts', hookFile]] as const) {
      await mkdir(path.join(projectDir, path.dirname(file)), { recursive: true })
      await writeFile(path.join(projectDir, file), text)
    }
    await mkdir(path.join(projectDir, 'selected-modules'))
    await writeFile(path.join(projectDir, 'selected-modules/protobase.config.ts'), `
      import { defineConfig } from '@protobase/config'
      import erp from '../../protobase.config'
      export default defineConfig({ modules: erp.modules })
    `)
    store = await createErpDatabase({ url, erpDir, base: 'http://localhost', email, password })
  }, timeout)

  afterAll(async () => {
    await stopProcess(child)
    await rm(projectDir, { recursive: true, force: true })
    await store?.dispose()
  }, 60_000)

  it('is built and served as the TypeScript config is: sign-in with its hooks, its API function, its write hook and job', async () => {
    const built = await run([bin, 'build', '--out', 'dist', '--extend', 'selected-modules'], projectDir, store.env)
    if (built.status !== 0) throw new Error(`protobase build failed:\n${built.stderr}`)
    const served = await serveOnFreePort((port) => {
      child = spawn(process.execPath, [bin, 'serve', 'dist'], { cwd: projectDir, env: { ...process.env, ...store.env, PORT: String(port), PROTOBASE_URL: `http://localhost:${port}` } })
      return child
    }, timeout - 10_000)
    try {
      const token = await signIn(served.base, email, password)
      const unpaid = await fetch(`${served.base}/api/functions/unpaid-orders`, { headers: { authorization: `Bearer ${token}` } })
      expect(unpaid.status).toBe(200)
      // The declared write hook (hooks/<name>.ts) enqueues the declared job, whose run (jobs/<name>.ts) changes the lead.
      expect(await createLead(served.base, token)).toBe('active')
      // So do the invoices module's.
      expect(await sendPastDueInvoice(served.base, token, store.env.DATABASE_URL)).toBe('overdue')
    } finally {
      await stopProcess(child)
    }
  }, timeout)
})
