import { describe, expect, it, vi } from 'vitest'
import { openPostgresDatabase, postgresTemplateReady } from '../../../test-support/postgres-database'
import { createUser } from '../src/better-auth/users'
import { mcpToolProviders, type McpToolsFor } from '../src/internal'
import { password, serveMcp } from './support/mcp-app'

// Two authenticated requests overlap inside the provider, so their queries cannot replay from one recording.
describe.skipIf(!(await postgresTemplateReady('auth')))('MCP request tools', () => {
  it('lists and calls only the current tools of each caller, including when answering a form', async () => {
    const database = await openPostgresDatabase('auth')
    const pool = database.pool()
    const existing = { dialect: database.dialect, query: async (text: string, params?: readonly unknown[]) => ({ rows: (await pool.query(text, params as unknown[])).rows }) }
    const names = new Map<string, string>()
    const ran = vi.fn()
    const report = vi.fn()
    let release: () => void
    const both = new Promise<void>((resolve) => { release = resolve })
    const seen = new Set<string>()
    const toolsFor: McpToolsFor = async (context) => {
      const client = context.session.client!.id
      seen.add(client)
      if (seen.size === 2) release()
      await both
      const name = names.get(client)
      if (!name) return []
      expect(context).not.toHaveProperty('approve')
      expect(context).not.toHaveProperty('formAnswer')
      expect(context.signal).toBeInstanceOf(AbortSignal)
      expect(context.db?.unscoped).toBeTypeOf('function')
      expect(context.openIdProvider).toBeDefined()
      return [{
        name, description: name, parameters: { type: 'object', properties: { id: { type: 'integer' } } },
        run: async (_args, caller) => {
          expect(caller.session).toBe(context.session)
          expect(caller.db).toBe(context.db)
          expect(caller.openIdProvider).toBe(context.openIdProvider)
          ran(client)
          if (!caller.formAnswer) return { message: 'Choose', requestedSchema: { type: 'object', properties: { value: { type: 'string' } } }, state: name }
          return JSON.stringify(caller.formAnswer)
        },
      }]
    }
    const app = await serveMcp(undefined, { existing, db: database.db, resources: [], admin: { mcp: { [mcpToolProviders]: [toolsFor] }, onUnhandledError: report } })
    const connect = async (name: string) => {
      const email = `${name}@example.com`
      await createUser(app.auth, { email, password })
      const { clientId, tokens } = await app.grant(email)
      names.set(clientId, name)
      const rpc = async (tool?: string, round = {}) => {
        const method = tool ? 'tools/call' : 'tools/list'
        const version = '2026-07-28'
        const params = {
          ...(tool && { name: tool, arguments: { id: 1 }, ...round }),
          _meta: {
            'io.modelcontextprotocol/protocolVersion': version,
            'io.modelcontextprotocol/clientCapabilities': { elicitation: {} },
            'io.modelcontextprotocol/clientInfo': { name: 'client', version: '1' },
          },
        }
        const response = await app.request('/api/mcp', {
          headers: { host: 'localhost:5173', accept: 'application/json, text/event-stream', 'mcp-protocol-version': version, 'mcp-method': method, ...(tool && { 'mcp-name': tool }), authorization: `Bearer ${tokens.access_token}` },
          body: { jsonrpc: '2.0', id: 1, method, params },
        })
        const text = await response.text()
        return JSON.parse(text.startsWith('{') ? text : text.split('\n').find((line) => line.startsWith('data: '))!.slice(6))
      }
      return { clientId, rpc, list: async () => (await rpc()).result.tools.map((entry: { name: string }) => entry.name) }
    }
    const first = await connect('first')
    const second = await connect('second')
    expect(seen.size).toBe(0)
    const fixed = ['list_resources', 'describe_resource', 'list_records', 'count_records', 'get_record', 'get_action', 'page_text']
    expect(await Promise.all([first.list(), second.list()])).toEqual([[...fixed, 'first'], [...fixed, 'second']])
    expect((await second.rpc('first')).error.message).toContain('Tool first not found')
    expect((await first.rpc('first', { arguments: { id: 'bad' } })).result.isError).toBe(true)
    const { result } = await first.rpc('first')
    expect(result.resultType).toBe('input_required')
    const key = Object.keys(result.inputRequests)[0]!
    const reply = { action: 'accept', content: { value: 'yes' } }
    const answer = { requestState: result.requestState, inputResponses: { [key]: reply } }
    const answered = await first.rpc('first', answer)
    expect(JSON.parse(answered.result.content[0].text)).toEqual({ state: 'first', ...reply })
    names.delete(second.clientId)
    expect((await second.rpc('second')).error.message).toContain('Tool second not found')
    expect(ran.mock.calls).toEqual([[first.clientId], [first.clientId]])
    expect(report).not.toHaveBeenCalled()
  }, 30_000)
})
