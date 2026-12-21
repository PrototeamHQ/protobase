import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { chromium, type Browser } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { f, resource, view } from '@protobase/schema'
import { createAdmin, createUser } from '@protobase/server'
import { betterAuthAuthenticator, createAuth } from '@protobase/server/internal'
import { buildShell, readShell } from '../../packages/cli/src/build/shell'
import { hostInternalClient, internalClientVariable } from '../../packages/cli/src/serve/host-internal-client'
import { serveStaticSite } from '../../packages/cli/src/serve/static-site'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../test-support/postgres-database'
import { startHttpServer } from './support/https-server'

const email = 'sam@example.com'
const password = 'correct horse battery'

const notes = resource('notes').table('notes').fields({ id: f.integer().readOnly(), title: f.text() }).primaryKey((r) => r.id)
const notesView = view<typeof notes>('notes').title((r) => r.title).names({ singular: 'Note', plural: 'Notes' })

// The hosting platform's client code as it ships, plain JavaScript that draws with what the shell hands it: a top bar
// action that reads with the shell's query client, with the shell's spinner while it reads, and a slot around the
// signed-out pages.
const client = `const { jsxRuntime: { jsx }, ui } = globalThis[Symbol.for('protobase.internal.shell')]
const Upgrade = () => {
  const plan = ui.useQuery({ queryKey: ['platform-plan'], queryFn: async () => 'free' })
  if (plan.isPending) return jsx(ui.Spinner, {})
  return jsx('a', { className: ui.buttonClass(), href: '/upgrade', children: 'Upgrade from the ' + plan.data + ' plan' })
}
const Around = ({ children }) => jsx('div', { title: 'platform guest access', children })
export default ui.defineInternalClient({ shellActions: Upgrade, beforeSignIn: Around })
`

// The production shell, as \`protobase serve\` serves it with the platform's client code named in the server's own
// environment, over an app with a note, in Chromium.
describe.skipIf(!(await postgresTemplateReady('auth')))("the hosting platform's client code in the shell", () => {
  let root: string
  let store: PostgresDatabase
  let server: Awaited<ReturnType<typeof startHttpServer>>
  let origin: string
  let browser: Browser

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'internal-client-'))
    const shellDir = path.join(root, 'shell')
    const publicDir = path.join(root, 'public')
    await mkdir(publicDir)
    await buildShell(shellDir)
    await writeFile(path.join(root, 'client.js'), client)
    const internalClient = hostInternalClient({ [internalClientVariable]: path.join(root, 'client.js') }, { cwd: root })!
    const site = { publicDir, spa: 'index.html', shell: { dir: shellDir, paths: (await readShell(shellDir)).paths }, internalClient }
    server = await startHttpServer()
    origin = `http://127.0.0.1:${server.port}`
    store = await openPostgresDatabase('auth')
    await store.exec(`create table notes (id integer generated always as identity primary key, title text not null); insert into notes (title) values ('Groceries')`)
    const auth = createAuth({ database: { dialect: store.dialect, type: 'postgres' }, baseURL: origin, secret: 'internal-client-secret-internal-client-1', mailer: false })
    await createUser(auth, { email, password })
    const app = createAdmin({ resources: [notes], views: [notesView], db: store.db, auth, authenticate: betterAuthAuthenticator({ auth }) })
    server.use((request) => (new URL(request.url).pathname.startsWith('/api/') ? app.fetch(request) : serveStaticSite(site, request)))
    browser = await chromium.launch()
  }, 240_000)

  afterAll(async () => {
    await browser?.close()
    await server?.close()
    await store?.close()
    if (root) await rm(root, { recursive: true, force: true })
  })

  it('draws around the signed-out pages, and in the top bar with the shell’s own query client once signed in', async () => {
    const context = await browser.newContext()
    const page = await context.newPage()
    const failures: string[] = []
    page.on('pageerror', (error) => failures.push(error.message))
    await page.goto(`${origin}/`)
    await page.locator('[title="platform guest access"]').getByRole('textbox').first().waitFor()
    const response = await context.request.post(`${origin}/api/auth/sign-in/email`, { data: { email, password }, headers: { origin } })
    expect(response.ok()).toBe(true)
    await page.goto(`${origin}/`)
    await page.getByRole('link', { name: 'Upgrade from the free plan' }).waitFor()
    expect(failures).toEqual([])
    await context.close()
  })
})
