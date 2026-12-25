import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { decodeJwt } from 'jose'
import { describe, expect, it, onTestFinished } from 'vitest'
import { bin, run, runFile } from '../../packages/cli/tests/support/auth-project'
import { serveRuntime } from '../../packages/cli/tests/support/serve-runtime'
import { defineTool } from '../../packages/server/src/assistant/tools'
import { authSchemaMigration } from '../../packages/server/src/better-auth/auth-schema'
import { buildAppAuth, type AuthSettings } from '../../packages/server/src/better-auth/auth-settings'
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

describe.skipIf(!(await postgresTemplateReady('empty')))('protobase-serve token from a built bundle', () => {
  it('uses the app’s user store and issues a bearer token accepted by the API and MCP', { timeout: 120_000 }, async () => {
    const database = await openPostgresDatabase('empty')
    const { dir, remove } = await tempDir()
    onTestFinished(remove)
    const project = join(dir, 'source')
    const bundle = join(dir, 'bundle')
    await mkdir(join(project, 'functions'), { recursive: true })
    const settings = { baseURL: origin, secret, mailer: false, mcp: true, roles: ['admin', 'sales'], tables: { user: { name: 'app_users', columns: { email_verified: 'address_confirmed' } } } } satisfies AuthSettings
    await writeFile(join(project, 'protobase.config.ts'), `
      export default ({ command }) => {
        if (command === 'serve') console.log('Loading app config')
        return ${JSON.stringify({ url: origin, secret, auth: settings })}
      }`)
    await writeFile(join(project, 'functions/unused.ts'), 'throw new Error("Unrelated API function loaded"); export default () => null\n')
    const env = { DATABASE_URL: database.url }
    const built = await run([bin, 'build', '--bun', '--out', bundle], project, env)
    expect(built.status, built.stderr).toBe(0)

    const auth = await buildAppAuth(settings, { db: database.db })
    await database.exec((await authSchemaMigration(auth))!)
    await createUser(auth, { email: 'root@example.com' })
    await createUser(auth, { email, role: 'sales' })
    const setVerified = (verified: boolean) => database.db.updateTable('auth.app_users').set({ address_confirmed: verified }).where('email', '=', email).execute()

    const issue = (address: string, ...options: string[]) => {
      const { file, args } = serveRuntime(['token', bundle, address, ...options])
      return runFile(file, args, dir, env)
    }
    const issued = await issue(email, '--ttl', '5m', '--verified-only')
    expect(issued.status, issued.stderr).toBe(0)
    expect(/^[\w-]+\.[\w-]+\.[\w-]+\n$/.test(issued.stdout)).toBe(true)
    expect(issued.stderr.includes('Loading app config')).toBe(true)
    const token = issued.stdout.trim()
    expect(issued.stderr.includes(token)).toBe(false)
    const { iat, exp } = decodeJwt(token)
    expect(exp! - iat!).toBe(300)

    const app = createAdmin({ auth, authenticate: betterAuthAuthenticator({ auth }), db: database.db, resources: [], options: { mcp: { tools: [readRole] } } })
    const api = `${origin}/api/openapi.json`
    const authorization = `Bearer ${token}`
    expect((await app.request(api)).status).toBe(401)
    expect((await app.request(api, { headers: { authorization } })).status).toBe(200)
    const mcp = await app.request(`${origin}/api/mcp`, {
      method: 'POST',
      headers: { host: new URL(origin).host, authorization, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: readRole.name, arguments: {} } }),
    })
    expect(await rpcResult(mcp)).toMatchObject({ content: [{ type: 'text', text: '["sales"]' }] })

    const expectRefusal = (result: Awaited<ReturnType<typeof issue>>, message: string) => {
      expect(result.status).toBe(1)
      expect(result.stdout.length).toBe(0)
      expect(result.stderr).toContain(message)
    }
    await setVerified(false)
    expectRefusal(await issue(email, '--verified-only'), `${email} is not verified`)
    expectRefusal(await run([bin, 'token', email, '--verified-only'], project, env), `${email} is not verified`)
    const permissive = await issue(email)
    expect(permissive.status, permissive.stderr).toBe(0)
    expect(/^[\w-]+\.[\w-]+\.[\w-]+\n$/.test(permissive.stdout)).toBe(true)
    await setUserBanned(auth, { email, banned: true })
    expectRefusal(await issue(email), `${email} is banned`)
    expectRefusal(await issue('missing@example.com'), 'No user with email missing@example.com')
  })
})
