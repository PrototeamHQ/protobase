import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, onTestFinished } from 'vitest'
import { bin, run } from '../../packages/cli/tests/support/auth-project'
import { betterAuthAuthenticator } from '../../packages/server/src/better-auth/authenticator'
import { buildAuth } from '../../packages/server/src/better-auth/create-auth'
import { createUser, setUserBanned } from '../../packages/server/src/better-auth/users'
import { createAdmin } from '../../packages/server/src/create-admin'
import { tempDir } from '../../packages/server/src/files/testing/temp-dir'
import { openPostgresDatabase, postgresTemplateReady } from '../../test-support/postgres-database'
import { email, origin, readRole, rpcResult, secret } from './host-token-support'

const prepare = async () => {
  const database = await openPostgresDatabase('auth')
  const { dir, remove } = await tempDir()
  onTestFinished(remove)
  await writeFile(join(dir, 'protobase.config.ts'), `export default ${JSON.stringify({ url: origin, secret, auth: { schema: 'public', mcp: true } })}\n`)
  const auth = await buildAuth({ database: { dialect: database.dialect, type: 'postgres' }, baseURL: origin, secret, mailer: false, mcp: true, roles: ['admin', 'sales'] })
  await createUser(auth, { email: 'root@example.com' })
  await createUser(auth, { email, role: 'sales' })
  const issued = await run([bin, 'token', email], dir, { DATABASE_URL: database.url })
  expect(issued.status, issued.stderr).toBe(0)

  const app = createAdmin({ auth, authenticate: betterAuthAuthenticator({ auth }), db: database.db, resources: [], options: { mcp: { tools: [readRole] } } })
  const rpc = (method: string, params = {}) => app.request(`${origin}/api/mcp`, {
    method: 'POST',
    headers: { host: new URL(origin).host, authorization: `Bearer ${issued.stdout.trim()}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  return { auth, printed: issued.stdout, rpc, call: () => rpc('tools/call', { name: readRole.name, arguments: {} }) }
}

// Each test's app and the token its CLI printed, a process of its own, are made before it, so its time is what it checks.
describe.skipIf(!(await postgresTemplateReady('auth')))('protobase token at MCP', () => {
  let project: Awaited<ReturnType<typeof prepare>>
  beforeEach(async () => { project = await prepare() })

  it('lists and calls tools with the token printed by the CLI', async () => {
    const { printed, rpc, call } = project
    expect(printed).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+\n$/)
    expect((await rpcResult(await rpc('tools/list'))).tools).toContainEqual(expect.objectContaining({ name: readRole.name }))
    expect(await rpcResult(await call())).toMatchObject({ content: [{ type: 'text', text: '["sales"]' }] })
  })

  it('refuses the token after a ban', async () => {
    const { auth, call } = project
    expect((await call()).status).toBe(200)
    await setUserBanned(auth, { email, banned: true })
    await expect.poll(async () => (await call()).status, { timeout: 4000 }).toBe(401)
  })
})
