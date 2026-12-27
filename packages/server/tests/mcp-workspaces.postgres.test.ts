import { describe, expect, it, vi } from 'vitest'
import { openPostgresDatabase, postgresTemplateReady } from '../../../test-support/postgres-database'
import { organizations } from '../../../test-support/server'
import { createUser } from '../src/better-auth/users'
import { workspaceMcpTools, type WorkspaceConnection } from '../src/internal'
import { workspaceClient } from './support/workspace-client'
import type { WorkspaceSend } from '../src/mcp/workspace-request'
import { password, secret, serveMcp } from './support/mcp-app'

const production = 'https://work.example.com'
const development = 'https://dev.example.com'

const workspace = async (baseURL: string, name: string) => {
  const database = await openPostgresDatabase('auth')
  const pool = database.pool()
  await database.exec('create table organizations (id integer generated always as identity primary key, name text not null)')
  await pool.query('insert into organizations (name) values ($1)', [name])
  const existing = { dialect: database.dialect, query: async (text: string, params?: readonly unknown[]) => ({ rows: (await pool.query(text, params as unknown[])).rows }) }
  const { app, auth, grant } = await serveMcp(undefined, {
    existing, db: database.db, resources: [organizations],
    auth: { baseURL, secret: secret + name, mcp: { path: '/records/mcp' } },
    admin: { mcp: { writes: { resources: ['organizations'] } } },
  })
  const email = 'reader@example.com'
  await createUser(auth, { email, password })
  const { tokens } = await grant(email)
  const target = { read: true, change: true, endpoint: auth.mcp!.resource, accessToken: async () => tokens.access_token }
  return { app, target, names: async () => (await pool.query('select name from organizations order by id')).rows.map((row) => row.name) }
}

// Each app uses its own database, signing keys and OAuth client. Only the HTTP hop runs in process.
describe.skipIf(!(await postgresTemplateReady('auth')))('one MCP server for two workspaces', () => {
  it('reads independently, returns the app approval to that app alone and isolates an outage', async () => {
    const [first, second] = await Promise.all([workspace(production, 'First'), workspace(development, 'Second')])
    const apps = new Map([[production, first], [development, second]])
    const connection: WorkspaceConnection = {
      id: 'grant',
      list: async () => [
        { protobase_url: production, name: 'First', environment: 'production', read: true, change: true },
        { protobase_url: development, name: 'Second', environment: 'development', read: true, change: true },
      ],
      resolve: async (origin) => apps.get(origin)?.target ?? (origin === 'https://other.example.com' ? 'unchosen' : 'unknown'),
    }
    const send = vi.fn<WorkspaceSend>(async (url, init) => {
      const { host, origin } = new URL(url)
      const headers = new Headers(init.headers)
      headers.set('host', host)
      return apps.get(origin)!.app.request(url, { ...init, headers })
    })
    const report = vi.fn()
    const { call } = workspaceClient(workspaceMcpTools({ secret: async () => secret, send, report }), connection)
    const read = async (protobase_url: string) => call('get_record', { protobase_url, resource: 'organizations', key: 1 })
    expect((await read('unknown.example.com')).content[0].text).toContain('list_protobase_urls')
    expect((await read('other.example.com')).content[0].text).toContain('not chosen')
    expect(send).not.toHaveBeenCalled()
    expect(JSON.parse((await read('work.example.com')).content[0].text).record).toEqual({ id: 1, name: 'First' })
    expect(JSON.parse((await read(development)).content[0].text).record).toEqual({ id: 1, name: 'Second' })

    const write = { protobase_url: production, resource: 'organizations', data: { name: 'Approved' } }
    const denied = await call('create_record', { ...write, resource: 'labels' })
    expect(JSON.parse(denied.content[0].text)).toEqual({ error: 'forbidden', message: 'Writes over MCP reach only organizations, not labels; nothing was written.' })
    const asked = await call('create_record', write)
    expect(asked.resultType).toBe('input_required')
    const [key] = Object.keys(asked.inputRequests)
    expect(asked.inputRequests[key!].params.message).toContain('Approved')
    expect(await first.names()).toEqual(['First'])
    const answer = { requestState: asked.requestState, inputResponses: { [key!]: { action: 'accept', content: { approve: true } } } }
    send.mockClear()
    expect((await call('create_record', { ...write, protobase_url: development }, answer)).isError).toBe(true)
    expect(send).not.toHaveBeenCalled()
    const saved = await call('create_record', write, answer)
    expect(JSON.parse(saved.content[0].text)).toMatchObject({ key: 2, record: { name: 'Approved' } })
    expect((await call('create_record', write, answer)).resultType).toBe('input_required')
    expect(await first.names()).toEqual(['First', 'Approved'])
    expect(await second.names()).toEqual(['Second'])

    expect(report).not.toHaveBeenCalled()
    const outage = new Error('offline')
    send.mockRejectedValueOnce(outage)
    expect(await read(production)).toMatchObject({ isError: true, content: [{ text: 'The workspace did not return a usable response.' }] })
    expect(report).toHaveBeenCalledExactlyOnceWith(outage)
    expect(JSON.parse((await read(development)).content[0].text).record).toEqual({ id: 1, name: 'Second' })
  })
})
