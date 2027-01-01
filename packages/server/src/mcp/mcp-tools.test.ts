import { describe, expect, it } from 'vitest'
import { defineTool } from '../assistant/tools'
import { mcpTools } from './mcp-tools'
import type { McpWrites } from './mcp-writes'

const names = (writes: McpWrites = false) => mcpTools({ writes }).map((tool) => tool.name)
const records = ['list_resources', 'describe_resource', 'list_records', 'count_records', 'get_record', 'get_action', 'page_text']

describe('mcpTools', () => {
  it('offers the record tools, and no SQL', () => {
    expect(names()).toEqual(records)
  })

  it('offers the write tools after the read tools with writes on', () => {
    expect(names(true)).toEqual([...records, 'create_record', 'update_record', 'delete_record', 'batch_write', 'run_action'])
  })

  it('offers the write tools on the listed resources only with writes limited', () => {
    expect(names({ resources: ['tasks'] })).toEqual([...records, 'create_record', 'update_record', 'delete_record', 'batch_write', 'run_action'])
    const writeTools = mcpTools({ writes: { resources: ['tasks'] } }).slice(records.length)
    const [batch, runAction] = writeTools.splice(-2)
    expect(batch!.description).toMatch(/It writes only tasks\.$/)
    expect(runAction!.description).toMatch(/It writes only tasks\.$/)
    const limited = expect.objectContaining({ description: 'The resource\'s name: one of tasks.' })
    expect([...writeTools, runAction!].map((tool) => (tool.parameters as { properties: Record<string, unknown> }).properties.resource)).toEqual([limited, limited, limited, limited])
  })

  it('offers the workflow tools with workflows on, the ones that save and run them only with writes on', () => {
    const tools = (writes: McpWrites) => mcpTools({ writes, workflows: { types: [], checkWith: () => ({ resources: [], triggers: {} }), readTrace: async () => [] } }).map((tool) => tool.name)
    const reads = ['list_workflow_types', 'list_workflows', 'get_workflow', 'validate_workflow', 'get_workflow_run', 'list_connections']
    expect(tools(false)).toEqual([...records, ...reads])
    expect(tools(true)).toEqual([...records, 'create_record', 'update_record', 'delete_record', 'batch_write', 'run_action', ...reads, 'create_workflow', 'update_workflow', 'run_workflow', 'enable_workflow'])
    expect(names(true)).not.toContain('list_workflows')
  })

  it('offers the custom steps\' tools with custom steps on, the ones that save, test and make runners only with writes on', () => {
    const customSteps = { test: async () => '', online: async () => ({ ids: [], builds: false }), register: async () => ({ token: '', expires_at: '', command: '', endpoint: '' }), mayIssue: async () => true }
    const tools = (writes: McpWrites) => mcpTools({ writes, workflows: { types: [], checkWith: () => ({ resources: [], triggers: {} }), readTrace: async () => [], customSteps } }).map((tool) => tool.name)
    const reads = ['list_workflow_types', 'list_workflows', 'get_workflow', 'validate_workflow', 'get_workflow_run', 'list_connections', 'get_custom_step', 'list_runners']
    expect(tools(false)).toEqual([...records, ...reads])
    expect(tools(true)).toEqual([...records, 'create_record', 'update_record', 'delete_record', 'batch_write', 'run_action', ...reads, 'create_workflow', 'update_workflow', 'run_workflow', 'enable_workflow', 'save_custom_step', 'test_custom_step', 'create_runner_token'])
  })

  it('offers list_comments where a resource takes comments, and add_comment after the write tools with writes on', () => {
    const tools = (writes: McpWrites, commented: string[]) => mcpTools({ writes, commented }).map((tool) => tool.name)
    expect(tools(false, [])).toEqual(records)
    expect(tools(false, ['tasks'])).toEqual([...records, 'list_comments'])
    expect(tools(true, ['tasks'])).toEqual([...records, 'create_record', 'update_record', 'delete_record', 'batch_write', 'run_action', 'list_comments', 'add_comment'])
    expect(tools({ resources: ['labels'] }, ['tasks'])).toEqual([...records, 'create_record', 'update_record', 'delete_record', 'batch_write', 'run_action', 'list_comments'])
  })

  it("offers the app's own tools after the built-in ones, whatever writes says", () => {
    const tool = (name: string) => defineTool({ name, description: name, parameters: { type: 'object' }, run: async () => name })
    const own = [tool('send_invoice'), tool('usage')]
    const tools = (writes: McpWrites) => mcpTools({ writes, own }).map((entry) => entry.name)
    expect(tools(false)).toEqual([...records, 'send_invoice', 'usage'])
    expect(tools(true)).toEqual([...records, 'create_record', 'update_record', 'delete_record', 'batch_write', 'run_action', 'send_invoice', 'usage'])
  })

  it("stops startup on an own tool named twice, or named as a built-in tool even one its options leave off", () => {
    const tool = (name: string) => defineTool({ name, description: name, parameters: { type: 'object' }, run: async () => name })
    for (const name of ['get_record', 'create_record', 'add_comment', 'save_custom_step', 'list_runners']) {
      expect(() => mcpTools({ writes: false, own: [tool(name)] })).toThrow(`The MCP tool "${name}" has the name of a built-in MCP tool; give it another name`)
    }
    expect(() => mcpTools({ writes: false, own: [tool('usage'), tool('usage')] })).toThrow('Two assistant tools are named "usage"')
  })

  it("offers only the app's tools with a connect page section, even under built-in names", () => {
    const input = { writes: false, ownOnly: true, commented: ['tasks'], workflows: { types: [], checkWith: () => ({ resources: [], triggers: {} }), readTrace: async () => [] } }
    const tool = defineTool({ name: 'get_record', description: 'Read a record', parameters: { type: 'object' }, run: async () => 'own' })
    expect(mcpTools(input)).toEqual([])
    expect(mcpTools({ ...input, own: [tool] })).toEqual([tool])
    expect(() => mcpTools({ ...input, own: [tool, tool] })).toThrow('Two assistant tools are named "get_record"')
  })
})
