import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { bin, run } from '../../packages/cli/tests/support/auth-project'
import { defineTool } from '../../packages/server/src/assistant/tools'
import { betterAuthAuthenticator } from '../../packages/server/src/better-auth/authenticator'
import { buildAuth } from '../../packages/server/src/better-auth/create-auth'
import { createUser, setUserBanned } from '../../packages/server/src/better-auth/users'
import { createAdmin } from '../../packages/server/src/create-admin'
import { tempDir } from '../../packages/server/src/files/testing/temp-dir'
import { openPostgresDatabase, postgresTemplateReady } from '../../test-support/postgres-database'

const origin = 'http://localhost:5173'
const email = 'ana@example.com'
const secret = 'test-secret-test-secret-test-secret-1234'

const readRole = defineTool({
  name: 'read_role',
  description: 'Reads the caller’s role.',
  parameters: { type: 'object', properties: {} },
  run: async (_args, { session }) => JSON.stringify(session.user.roles),
})

const rpcResult = async (response: Response) => {
  expect(response.status, await response.clone().text()).toBe(200)
  const body = await response.text()
  const data = body.trimStart().startsWith('{') ? body : body.split('\n').find((line) => line.startsWith('data: '))!.slice(6)
  const message = JSON.parse(data)
  expect(message.error).toBeUndefined()
  return message.result
}

describe.skipIf(!(await postgresTemplateReady('auth')))('protobase token at MCP', () => {
  it('lists and calls tools with the token printed by the CLI and refuses it after a ban', async () => {
    const database = await openPostgresDatabase('auth')
    const { dir, remove } = await tempDir()
    onTestFinished(remove)
    await writeFile(join(dir, 'protobase.config.ts'), `export default ${JSON.stringify({ url: origin, secret, auth: { schema: 'public', mcp: true } })}\n`)
    const auth = await buildAuth({ database: { dialect: database.dialect, type: 'postgres' }, baseURL: origin, secret, mailer: false, mcp: true, roles: ['admin', 'sales'] })
    await createUser(auth, { email: 'root@example.com' })
    await createUser(auth, { email, role: 'sales' })
    const issued = await run([bin, 'token', email], dir, { DATABASE_URL: database.url })
    expect(issued.status, issued.stderr).toBe(0)
    expect(issued.stdout).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+\n$/)
    const token = issued.stdout.trim()

    const app = createAdmin({ auth, authenticate: betterAuthAuthenticator({ auth }), db: database.db, resources: [], options: { mcp: { tools: [readRole] } } })
    const rpc = (method: string, params = {}) => app.request(`${origin}/api/mcp`, {
      method: 'POST',
      headers: { host: new URL(origin).host, authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })
    const call = () => rpc('tools/call', { name: readRole.name, arguments: {} })
    expect((await rpcResult(await rpc('tools/list'))).tools).toContainEqual(expect.objectContaining({ name: readRole.name }))
    expect(await rpcResult(await call())).toMatchObject({ content: [{ type: 'text', text: '["sales"]' }] })

    await setUserBanned(auth, { email, banned: true })
    await expect.poll(async () => (await call()).status, { timeout: 5000 }).toBe(401)
  })
})
