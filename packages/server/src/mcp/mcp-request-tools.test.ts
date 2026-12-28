import { createMcpHandler, type McpServer } from '@modelcontextprotocol/server'
import type { Db } from '@protobase/query'
import { describe, expect, it, vi } from 'vitest'
import type { McpTool, ToolContext } from '../assistant/tools'
import { forbidden } from '../problem'
import { requestToolServer, type McpToolsFor } from './mcp-request-tools'
import { testApprovals } from './testing/test-approvals'

const db = {} as Db
const context = { session: { user: { id: 1, roles: ['reader'] } } } as Omit<ToolContext, 'approve'>
const tool = (name: string): McpTool => ({ name, description: name, parameters: { type: 'object' }, run: async () => name })
const fixed = tool('fixed')
const input = { info: { name: 'App', version: '1' }, tools: [fixed], context, report: vi.fn(), approvals: testApprovals() }
const rpc = async (server: McpServer, name?: string, args = {}) => {
  const handler = createMcpHandler(() => server, { legacy: 'stateless' })
  const response = await handler.fetch(new Request('http://localhost/api/mcp', {
    method: 'POST',
    headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', 'mcp-protocol-version': '2025-11-25' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: name ? 'tools/call' : 'tools/list', params: name ? { name, arguments: args } : {} }),
  }))
  const text = await response.text()
  return JSON.parse(text.startsWith('{') ? text : text.split('\n').find((line) => line.startsWith('data: '))!.slice(6)).result
}

describe('MCP request tools', () => {
  it('reports a failed provider once and keeps the fixed tools and other providers', async () => {
    const report = vi.fn()
    const failure = new Error('no list')
    const serve = requestToolServer([async () => { throw failure }, () => [tool('other')]], db, true)
    const served = await serve({ ...input, report })
    expect(report.mock.calls).toEqual([[failure]])
    expect(served.toolInputSchemaJson('fixed')).toEqual(fixed.parameters)
    expect(served.toolInputSchemaJson('other')).toEqual({ type: 'object' })
  })

  const circular: Record<string, unknown> = { type: 'object' }
  circular.self = circular
  it.each([
    ['not a list', undefined],
    ['fixed name', [tool('fixed')]],
    ['earlier provider', [tool('first')]],
    ['same list', [tool('partial')]],
    ['invalid name', [tool('bad name')]],
    ['reserved by the SDK', [tool('constructor')]],
    ['missing schema', [{ ...tool('bad'), parameters: undefined }]],
    ['circular schema', [{ ...tool('bad'), parameters: circular }]],
    ['unsupported dialect', [{ ...tool('bad'), parameters: { type: 'object', $schema: 'http://json-schema.org/draft-04/schema#' } }]],
    ['unresolved reference', [{ ...tool('bad'), parameters: { type: 'object', $ref: '#/$defs/missing' } }]],
    ['non-object schema', [{ ...tool('bad'), parameters: { type: 'string' } }]],
  ] as const)('drops only the unusable list (%s) and reports it once per request', async (_, bad) => {
    const report = vi.fn()
    const invalid = () => bad && [tool('partial'), ...bad]
    const serve = requestToolServer([() => [tool('first')], invalid as McpToolsFor, () => [tool('last')]], db, true)
    const listed = await rpc(await serve({ ...input, report }))
    expect(listed.tools.map((entry: McpTool) => entry.name)).toEqual(['fixed', 'first', 'last'])
    expect(await rpc(await serve({ ...input, report }), 'fixed')).toEqual({ content: [{ type: 'text', text: 'fixed' }] })
    expect(report.mock.calls).toEqual([[expect.any(Error)], [expect.any(Error)]])
  })

  it('reserves disabled built-ins only on a built-in endpoint', async () => {
    const report = vi.fn()
    const provider = () => [tool('create_record')]
    const served = await requestToolServer([provider], db, false)({ ...input, report })
    expect(served.toolInputSchemaJson('create_record')).toBeUndefined()
    expect(report.mock.calls).toEqual([[new Error('The MCP tool "create_record" has the name of a built-in MCP tool; give it another name')]])
    const own = await requestToolServer([provider], db, true)(input)
    expect(own.toolInputSchemaJson('create_record')).toEqual({ type: 'object' })
  })

  it('stops waiting after five seconds even if a provider ignores cancellation', async () => {
    vi.useFakeTimers()
    try {
      const report = vi.fn()
      const stuck = vi.fn<McpToolsFor>(() => new Promise(() => {}))
      const serving = requestToolServer([stuck, () => [tool('other')]], db, true)({ ...input, report })
      await vi.advanceTimersByTimeAsync(4999)
      const signal = stuck.mock.calls[0]![0].signal!
      expect(signal.aborted).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      const served = await serving
      expect(signal.aborted).toBe(true)
      expect(report.mock.calls).toEqual([[new Error('MCP tool provider timed out after 5000 ms')]])
      expect(served.toolInputSchemaJson('fixed')).toEqual(fixed.parameters)
      expect(served.toolInputSchemaJson('other')).toEqual({ type: 'object' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not report refusals, read-only writes or a disconnected caller', async () => {
    const report = vi.fn()
    const refused = () => { throw forbidden('denied', 'No access') }
    const readOnly = async () => { throw Object.assign(new Error('read only'), { code: '25006' }) }
    await requestToolServer([refused, readOnly], db, true)({ ...input, report })
    const end = new AbortController()
    const pending = requestToolServer([() => new Promise(() => {})], db, true)({ ...input, report, context: { ...context, signal: end.signal } })
    end.abort()
    await pending
    expect(report).not.toHaveBeenCalled()
  })

  it('validates calls for each caller even when the two schemas share an id', async () => {
    const serve = requestToolServer([({ session }) => [{
      ...tool('own'), parameters: { type: 'object', $id: 'https://example.test/own', properties: { id: { const: session.user.id } } },
    }]], db, true)
    const call = async (id: number) => rpc(await serve({ ...input, context: { ...context, session: { user: { id, roles: [] } } } }), 'own', { id: 1 })
    expect(await call(1)).toEqual({ content: [{ type: 'text', text: 'own' }] })
    expect((await call(2)).isError).toBe(true)
  })

  it('keeps discovery available when a caller has no tools', async () => {
    const served = await requestToolServer([() => []], db, true)({ ...input, tools: [] })
    expect(served.server.getCapabilities().tools).toEqual({ listChanged: true })
  })
})
