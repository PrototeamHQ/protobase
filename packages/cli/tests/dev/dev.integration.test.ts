import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { pdfText } from '../../../../test-support/pdf-text'
import { bin, createAuthProject, run } from '../support/auth-project'
import { databaseReachable, testDatabaseUrl } from '../support/database'

const root = path.resolve(__dirname, '../../../..')
const url = testDatabaseUrl()
const hasApp = ['index.html', 'main.tsx'].every((file) => existsSync(path.join(root, 'packages/ui/src/app', file)))

const reachable = await databaseReachable(url)

const freePort = () =>
  new Promise<number>((resolve) => {
    const server = createServer().listen(0, () => {
      const { port } = server.address() as { port: number }
      server.close(() => resolve(port))
    })
  })

// Subprocess startup (and the temporary auth database) is slow under load, so the hooks get a generous timeout.
const startupTimeout = 90_000

// Resolves with the child's output once it prints the ready line; rejects with that output if it exits first.
const untilReady = (child: ChildProcess) =>
  new Promise<string>((resolve, reject) => {
    let output = ''
    const timer = setTimeout(() => reject(new Error(`protobase dev not ready in time:\n${output}`)), startupTimeout - 5_000)
    const collect = (chunk: Buffer) => {
      output += chunk
      if (!output.includes('protobase dev ready')) return
      clearTimeout(timer)
      resolve(output)
    }
    child.stdout?.on('data', collect)
    child.stderr?.on('data', collect)
    child.once('exit', (code) => {
      clearTimeout(timer)
      reject(new Error(`protobase dev exited with ${code}:\n${output}`))
    })
  })

// A function that answers a PDF document, as `definePdf` renders it with React PDF.
const receiptFunction = `import { createElement as h } from 'react'
import { defineFunction } from '@protobase/server'
import { definePdf, Document, Page, Text } from '@protobase/documents/pdf'
const receipt = definePdf({ name: 'receipt', component: ({ number }: { number: string }) => h(Document, null, h(Page, null, h(Text, null, \`Receipt \${number}\`))) })
export default defineFunction(async (request) => new Response(await receipt.render({ number: new URL(request.url).pathname.slice(1) }), { headers: { 'content-type': 'application/pdf' } }))
`

describe.skipIf(!reachable || !hasApp)('protobase dev in a project with real auth', () => {
  let child: ChildProcess
  let cacheDir: string
  let project: Awaited<ReturnType<typeof createAuthProject>>
  let created: Awaited<ReturnType<typeof run>>
  let issued: Awaited<ReturnType<typeof run>>
  let token: string
  let port: number
  let banner: string

  beforeAll(async () => {
    port = await freePort()
    cacheDir = await mkdtemp(path.join(tmpdir(), 'protobase-dev-cache-'))
    // With the Supabase-compatible API on, so the function with supabase: true answers at /api/sb/functions/v1.
    project = await createAuthProject(url, { supabaseApi: true })
    const { projectDir, env } = project
    await mkdir(path.join(projectDir, 'functions'))
    await writeFile(path.join(projectDir, 'protobase.theme.css'), ':root {\n  --primary: #0d9488;\n}\n')
    await writeFile(path.join(projectDir, 'functions/whoami.ts'), `import { defineFunction } from '@protobase/server'\nexport default defineFunction((request, { session }) => Response.json({ path: new URL(request.url).pathname, roles: session.user.roles }))\n`)
    await writeFile(path.join(projectDir, 'functions/supabase-env.ts'), `import { defineFunction } from '@protobase/server'\nexport default defineFunction({ public: true, supabase: true }, { fetch: (request: Request) => Response.json({ path: new URL(request.url).pathname, url: process.env.SUPABASE_URL, jwks: process.env.SUPABASE_JWKS_URL }) })\n`)
    await writeFile(path.join(projectDir, 'functions/receipt.ts'), receiptFunction)
    // Started before the first user, whom its startup message then says how to create.
    child = spawn(process.execPath, [bin, 'dev', '--port', String(port), '--cache-dir', cacheDir], {
      cwd: projectDir,
      env: { ...process.env, ...env, DATABASE_URL: url, npm_config_user_agent: 'bun/1.4.2 npm/? node/v22.12.0 darwin arm64' },
    })
    banner = await untilReady(child)
    // The users commands through the real binary: bin → Vite's module runner → the project's protobase.config.ts → a pg
    // Pool. What they do is covered in process by users.test.ts.
    created = await run([bin, 'users', 'create', 'dev@example.com', '--role', 'viewer', '--password-stdin'], projectDir, env, 'a-long-test-password\n')
    if (created.status !== 0) throw new Error(`users create failed:\n${created.stderr}`)
    issued = await run([bin, 'token', 'dev@example.com', '--ttl', '30m'], projectDir, env)
    token = issued.stdout.trim()
  }, startupTimeout)

  afterAll(async () => {
    const exited = new Promise((resolve) => child?.once('exit', resolve))
    child?.kill('SIGTERM')
    await exited
    await rm(cacheDir, { recursive: true, force: true })
    await project?.dispose()
  }, 60_000)

  it('has users create make the first admin from --password-stdin, whatever --role says', () => {
    expect(created.stderr).toBe('')
    expect(created.stdout).toBe('Created admin dev@example.com, shown in the app as Superuser\n')
  })

  it('prints the exact command that creates the first admin while there are no users', () => {
    expect(banner).toContain('  login    no users yet; create the first admin with:\n             bun run protobase users create you@example.com --generate-password\n')
  })

  // `localhost` is either address, depending on the runtime and the browser.
  it('answers on both loopback addresses', async () => {
    for (const host of ['127.0.0.1', '[::1]']) expect((await fetch(`http://${host}:${port}/api/meta`)).status).toBe(401)
  })

  it('refuses to start a second server on its port, naming the address', async () => {
    const { projectDir, env } = project
    const second = await run([bin, 'dev', '--port', String(port)], projectDir, { ...env, DATABASE_URL: url })
    expect(second.status).toBe(1)
    expect(second.stderr).toContain(`Port ${port} is in use by another server on 127.0.0.1, which would answer http://localhost:${port} instead`)
  })

  it('has token print only a JWT on stdout for an existing user', () => {
    expect(issued.status).toBe(0)
    expect(issued.stdout).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+\n$/)
  })

  it('serves /api/meta to a bearer token and refuses everyone else', async () => {
    const meta = `http://localhost:${port}/api/meta`
    const signedIn = await fetch(meta, { headers: { authorization: `Bearer ${token}` } })
    expect(signedIn.status).toBe(200)
    expect(signedIn.headers.get('x-meta-version')).toBeTruthy()
    expect((await fetch(meta)).status).toBe(401)
  })

  it('serves the functions in ./functions to a bearer token and refuses everyone else', async () => {
    const whoami = `http://localhost:${port}/api/functions/whoami/me`
    const signedIn = await fetch(whoami, { headers: { authorization: `Bearer ${token}` } })
    expect(await signedIn.json()).toEqual({ path: '/me', roles: expect.any(Array) })
    expect((await fetch(whoami)).status).toBe(401)
  })

  it('renders a PDF document in a function', async () => {
    const response = await fetch(`http://localhost:${port}/api/functions/receipt/R-7`, { headers: { authorization: `Bearer ${token}` } })
    expect(response.headers.get('content-type')).toBe('application/pdf')
    expect(pdfText(new Uint8Array(await response.arrayBuffer()))).toBe('Receipt R-7')
  })

  it("serves a function at supabase-js's /api/sb/functions/v1 too, with Supabase's variables of this app", async () => {
    const response = await fetch(`http://localhost:${port}/api/sb/functions/v1/supabase-env/x`)
    const origin = `http://localhost:${port}`
    expect(await response.json()).toEqual({ path: '/supabase-env/x', url: `${origin}/api/sb`, jwks: `${origin}/api/sb/auth/v1/.well-known/jwks.json` })
  })

  // The page's tests go last: fetching the page has Vite transform the whole admin app in the background, in the process
  // that also forwards the API's requests, which on a busy machine holds those up for seconds.
  it('names the modules it shares with plugins in the page\'s import map, each a module exporting its names', async () => {
    const page = await (await fetch(`http://localhost:${port}/`, { headers: { accept: 'text/html' } })).text()
    const [, json] = /<script type="importmap">(.*?)<\/script>/.exec(page) ?? []
    const { imports } = JSON.parse(json!) as { imports: Record<string, string> }
    expect(imports).toEqual({
      react: '/@id/__x00__protobase-shared:react',
      'react/jsx-runtime': '/@id/__x00__protobase-shared:react/jsx-runtime',
      'react-dom': '/@id/__x00__protobase-shared:react-dom',
      '@protobase/ui': '/@id/__x00__protobase-shared:@protobase/ui',
    })
    expect(page.indexOf('type="importmap"')).toBeLessThan(page.indexOf('type="module"'))
    const react = await fetch(`http://localhost:${port}${imports.react}`)
    expect(react.headers.get('content-type')).toMatch(/javascript/)
    expect(await react.text()).toMatch(/export const \{[^}]*\buseState\b/)
  })

  it("links the project's theme after the app's stylesheets, checked and minified as the build writes it", async () => {
    const page = await (await fetch(`http://localhost:${port}/`, { headers: { accept: 'text/html' } })).text()
    expect(page).toContain('<link rel="stylesheet" href="/protobase.theme.css">')
    const theme = await fetch(`http://localhost:${port}/protobase.theme.css`)
    expect(theme.headers.get('content-type')).toContain('text/css')
    expect(await theme.text()).toBe(':root{--primary:#0d9488}')
  })
})
