import { McpServer } from '@modelcontextprotocol/server'
import { expect } from 'vitest'
import { mcpHandler } from '../../src/mcp/mcp-handler'
import type { WorkspaceConnection, workspaceMcpTools } from '../../src/mcp/workspace-tools'

const resource = 'https://host.example.com/mcp'
type ListedTool = { name: string; inputSchema: { properties: Record<string, unknown>; required: string[] } }

const version = '2026-07-28'

export const workspaceClient = (register: ReturnType<typeof workspaceMcpTools>, connection: WorkspaceConnection) => {
  const handle = mcpHandler({
    resource, scope: 'mcp',
    authenticate: () => ({ user: { id: 1, roles: [] }, client: { id: 'outside', scopes: ['mcp'], expiresAt: Infinity } }),
    server: () => register(new McpServer({ name: 'host', version: '1' }), connection),
  })
  const request = (name?: string, args?: object, answers?: object, capabilities: object = { elicitation: {} }, signal?: AbortSignal) => {
    const method = name ? 'tools/call' : 'tools/list'
    return handle(new Request(resource, {
      method: 'POST', signal,
      headers: {
        host: new URL(resource).host, 'content-type': 'application/json', accept: 'application/json, text/event-stream',
        authorization: 'Bearer outer-token', cookie: 'outer-cookie', dpop: 'outer-proof', 'x-forwarded-for': '192.0.2.1',
        'mcp-protocol-version': version, 'mcp-method': method, ...(name && { 'mcp-name': name }),
      },
      body: JSON.stringify({
        jsonrpc: '2.0', id: 75, method,
        params: {
          ...(name && { name, arguments: args }), ...answers,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': version,
            'io.modelcontextprotocol/clientCapabilities': capabilities,
            'io.modelcontextprotocol/clientInfo': { name: 'outside', version: '1' },
            private: 'outer-metadata',
          },
        },
      }),
    }))
  }
  const post = async (...params: Parameters<typeof request>) => {
    const response = await request(...params)
    const message = await response.json() as { result?: any; error?: unknown }
    expect(message.error).toBeUndefined()
    return message.result
  }
  return { request, tools: async (): Promise<ListedTool[]> => (await post()).tools, call: post }
}
