import type { Db } from '@protobase/query'
import { describe, expect, it, vi } from 'vitest'
import type { McpTool, ToolContext } from '../assistant/tools'
import { requestToolServer, type McpToolsFor } from './mcp-request-tools'
import { testApprovals } from './testing/test-approvals'

const db = {} as Db
const context = { session: { user: { id: 1, roles: ['reader'] } } } as Omit<ToolContext, 'approve'>
const tool = (name: string): McpTool => ({ name, description: name, parameters: { type: 'object' }, run: async () => name })
const fixed = tool('fixed')
const input = { info: { name: 'App', version: '1' }, tools: [fixed], context, report: vi.fn(), approvals: testApprovals() }
const server = (providers: McpToolsFor[]) => requestToolServer(providers, db, true)(input)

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

  it('refuses duplicates across the combined list and reserves disabled built-ins only on a built-in endpoint', async () => {
    await expect(server([() => [tool('fixed')]])).rejects.toThrow('Two assistant tools are named "fixed"')
    await expect(server([() => [tool('same')], () => [tool('same')]])).rejects.toThrow('Two assistant tools are named "same"')
    await expect(server([() => [tool('bad name')]])).rejects.toThrow('Assistant tool name "bad name"')
    const provider = () => [tool('create_record')]
    await expect(requestToolServer([provider], db, false)(input)).rejects.toThrow('"create_record" has the name of a built-in MCP tool')
    expect((await server([provider])).toolInputSchemaJson('create_record')).toEqual({ type: 'object' })
  })

  it('keeps discovery available when a caller has no tools', async () => {
    const served = await requestToolServer([() => []], db, true)({ ...input, tools: [] })
    expect(served.server.getCapabilities().tools).toEqual({ listChanged: true })
  })
})
