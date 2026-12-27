import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AuthConfig } from '@protobase/config'
import { f, resource } from '@protobase/schema'
import { decodeJwt } from 'jose'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { bin, run, runFile } from '../../packages/cli/tests/support/auth-project'
import { serveRuntime } from '../../packages/cli/tests/support/serve-runtime'
import { authSchemaMigration } from '../../packages/server/src/better-auth/auth-schema'
import { buildAppAuth } from '../../packages/server/src/better-auth/auth-settings'
import { betterAuthAuthenticator } from '../../packages/server/src/better-auth/authenticator'
import { issueToken } from '../../packages/server/src/better-auth/tokens'
import { createUser, setUserBanned, setUserRole } from '../../packages/server/src/better-auth/users'
import { createAdmin } from '../../packages/server/src/create-admin'
import { tempDir } from '../../packages/server/src/files/testing/temp-dir'
import { openPostgresDatabase, postgresTemplateReady } from '../../test-support/postgres-database'
import { email, origin, readRole, rpcResult, secret } from './host-token-support'

const account = {
  label: 'Workflow account',
  scopes: ['openid'],
  oauth: {
    authorization_url: 'https://identity.example.com/authorize',
    token_url: 'https://identity.example.com/token',
    user_info_url: 'https://identity.example.com/userinfo',
  },
}
const plugin = { name: 'example', label: 'Example', connections: { account } }

describe.skipIf(!(await postgresTemplateReady('empty')))('protobase-serve token from a built bundle', () => {
  it('uses the app’s user store and issues a bearer token accepted by the API and MCP', { timeout: 120_000 }, async () => {
    const database = await openPostgresDatabase('empty')
    const { dir, remove } = await tempDir()
    onTestFinished(remove)
    const project = join(dir, 'source')
    const bundle = join(dir, 'bundle')
    await mkdir(join(project, 'functions'), { recursive: true })
    await mkdir(join(project, 'workflows/plugins'), { recursive: true })
    await writeFile(join(project, 'workflows/plugins/example.ts'), `export default ${JSON.stringify(plugin)}\n`)
    const settings = {
      mailer: false,
      mcp: true,
      encryptOAuthTokens: true,
      roles: ['admin', 'sales'],
      tables: { user: { name: 'app_users', columns: { email_verified: 'address_confirmed' } } },
      connections: { 'example:account': { clientId: 'example-client', clientSecret: 'example-client-secret' } },
    } satisfies AuthConfig
    await writeFile(join(project, 'protobase.config.ts'), `
      export default ({ command }) => {
        if (command === 'serve') console.log('Loading app config')
        return ${JSON.stringify({ url: origin, secret, auth: settings, workflows: {} })}
      }`)
    await writeFile(join(project, 'functions/unused.ts'), 'throw new Error("Unrelated API function loaded"); export default () => null\n')
    const env = { DATABASE_URL: database.url }
    const built = await run([bin, 'build', '--bun', '--out', bundle], project, env)
    expect(built.status, built.stderr).toBe(0)

    const auth = await buildAppAuth({ ...settings, baseURL: origin, secret }, {
      db: database.db,
      workflowConnections: { declared: [{ plugin: plugin.name, name: 'account', declaration: account }], allowPrivateAddresses: false },
    })
    await database.exec((await authSchemaMigration(auth))!)
    const root = await createUser(auth, { email: 'root@example.com' })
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
    const source = await run([bin, 'token', email, '--verified-only'], project, env)
    expect(source.status, source.stderr).toBe(0)
    expect(/^[\w-]+\.[\w-]+\.[\w-]+\n$/.test(source.stdout)).toBe(true)

    await database.exec("create table vaults (id integer primary key, recovery_code text not null); insert into vaults values (1, 'recover-main')")
    const vaults = resource('vaults').table('vaults').fields({ id: f.integer().readOnly(), recovery_code: f.text().strongSignIn() }).primaryKey((r) => r.id)
    const authenticate = betterAuthAuthenticator({ auth })
    const app = createAdmin({ auth, authenticate, db: database.db, resources: [vaults], options: { audit: { publish: async () => {} }, mcp: { tools: [readRole] } } })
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
    await setUserRole(auth, { email, role: 'admin,sales' })
    await expect(issueToken(auth, { email })).rejects.toThrow('admin, sales')
    expectRefusal(await issue(email), '--role with one of admin, sales')
    const selected = await issue(email, '--role', 'sales', '--client', 'Import script')
    expect(selected.status, selected.stderr).toBe(0)
    const named = selected.stdout.trim()
    const { jti } = decodeJwt(named)
    expect(decodeJwt(named)).toMatchObject({ role: 'sales', client_id: 'host-client:Import script', jti: expect.any(String) })
    const second = await issueToken(auth, { email, role: 'sales', client: 'Import script' })
    expect(decodeJwt(second.token).jti).not.toBe(jti)
    const headers = { authorization: `Bearer ${named}`, 'content-type': 'application/json' }
    expect((await authenticate(new Request(api, { headers }))).client).toEqual({ id: 'host-client:Import script', scopes: ['api', 'mcp'] })
    const reveal = await app.request(`${origin}/api/v1/vaults/1:reveal`, { method: 'POST', headers, body: JSON.stringify({ field: 'recovery_code' }) })
    expect(reveal.status).toBe(403)
    expect(await reveal.json()).toMatchObject({ type: 'urn:protobase:problem:strong-sign-in-required' })
    await setUserRole(auth, { email, role: 'sales' })
    await setVerified(false)
    expectRefusal(await issue(email, '--verified-only'), `${email} is not verified`)
    expectRefusal(await run([bin, 'token', email, '--verified-only'], project, env), `${email} is not verified`)
    const permissive = await issue(email)
    expect(permissive.status, permissive.stderr).toBe(0)
    expect(/^[\w-]+\.[\w-]+\.[\w-]+\n$/.test(permissive.stdout)).toBe(true)
    await setUserBanned(auth, { email, banned: true })
    expectRefusal(await issue(email), `${email} is banned`)
    expectRefusal(await issue('missing@example.com'), 'No user with email missing@example.com')

    // Change the verified address after the initial lookup, before issuance reads the claims.
    const { adapter } = await auth.$context
    const findOne = adapter.findOne.bind(adapter)
    const lookup = vi.spyOn(adapter, 'findOne').mockImplementationOnce(async (query) => {
      const found = await findOne(query)
      await database.db.updateTable('auth.app_users').set({ email: 'new@example.com' }).where('id', '=', root.id).execute()
      return found
    })
    onTestFinished(() => { lookup.mockRestore() })
    await expect(issueToken(auth, { email: root.email, verifiedOnly: true })).rejects.toThrow(`No user with email ${root.email}`)
  })
})
