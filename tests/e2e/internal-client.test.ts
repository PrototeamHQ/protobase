import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { chromium, type Browser } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { f, resource, view } from '@protobase/schema'
import { createAdmin, createUser } from '@protobase/server'
import { betterAuthAuthenticator, createAuth } from '@protobase/server/internal'
import { readShell } from '../../packages/cli/src/build/installed-shell'
import { buildShell } from '../../packages/cli/src/build/shell'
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

// What a hosting platform answers itself, in front of the files `serveStaticSite` gives: the module at a path named by
// its content's hash, and the shell's page naming that path for the root and every navigation.
const clientPath = `/-/internal-client.${createHash('sha256').update(client).digest('hex').slice(0, 12)}.js`
const platformAnswer = (request: Request, page: string) => {
  const { pathname } = new URL(request.url)
  if (pathname === clientPath) return new Response(client, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=31536000, immutable' } })
  if (!request.headers.get('accept')?.includes('text/html')) return
  return new Response(page.replace('</head>', `<meta name="protobase-internal-client" content="${clientPath}"></head>`), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' } })
}

// The production shell with the platform's client code named in its page, over an app with a note, in Chromium.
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
    const site = { publicDir, spa: 'index.html', shell: { dir: shellDir, paths: (await readShell(shellDir)).paths } }
    const page = await readFile(path.join(shellDir, 'index.html'), 'utf8')
    server = await startHttpServer()
    origin = `http://127.0.0.1:${server.port}`
    store = await openPostgresDatabase('auth')
    await store.exec(`create table notes (id integer generated always as identity primary key, title text not null); insert into notes (title) values ('Groceries')`)
    const auth = createAuth({ database: { dialect: store.dialect, type: 'postgres' }, baseURL: origin, secret: 'internal-client-secret-internal-client-1', mailer: false })
    await createUser(auth, { email, password })
    const app = await createAdmin({ resources: [notes], views: [notesView], db: store.db, auth, authenticate: betterAuthAuthenticator({ auth }) })
    server.use((request) => (new URL(request.url).pathname.startsWith('/api/') ? app.fetch(request) : (platformAnswer(request, page) ?? serveStaticSite(site, request))))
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
