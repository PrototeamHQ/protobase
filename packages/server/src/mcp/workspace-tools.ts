import { fromJsonSchema, isInputRequiredResult, type CallToolResult, type McpServer, type ServerContext } from '@modelcontextprotocol/server'
import type { AssistantTool } from '../assistant/tools'
import { messages } from '../locale/messages'
import { headersLocale } from '../locale/request-locale'
import { asksForms, capabilitiesOf } from './mcp-approval'
import { standardReadTools, standardWriteTools } from './mcp-tools'
import { workspaceApprovals } from './workspace-approval'
import { workspaceRequest, type WorkspaceSend } from './workspace-request'

type Access = { read: boolean; change: boolean }
export type McpWorkspace = Access & { protobase_url: string; name: string; environment: 'production' | 'development' }

export type WorkspaceTarget = 'unknown' | 'unchosen' | (Access & {
  /** The exact public MCP resource for this workspace, supplied by the directory. */
  endpoint: string
  /** A short-lived access token for this app alone, with MCP scope. */
  accessToken: () => Promise<string>
})

export type WorkspaceConnection = {
  /** Stable across refreshes and unique to this person's grant to this client. */
  id: string
  /** Only workspaces chosen for this connection. */
  list: () => Promise<readonly McpWorkspace[]>
  /** Check the public directory and the live grant together. Return 'unknown' for any address to keep private. */
  resolve: (origin: string) => Promise<WorkspaceTarget>
}

const text = messages('mcp/workspaces')
const failed = (message: string): CallToolResult => ({ content: [{ type: 'text', text: message }], isError: true })

// This is only a directory key. No part of it is used to construct the outgoing request.
const originOf = (value: unknown) => {
  if (typeof value !== 'string' || !/^(?:https:\/\/)?[^\s/\\@?#]+\/?$/i.test(value)) return
  const url = URL.parse(/^https:\/\//i.test(value) ? value : `https://${value}`)
  if (url?.protocol === 'https:') return url.origin
}

const routed = ({ name, description, annotations, parameters, title }: AssistantTool, operation: keyof Access) => {
  const { properties, required = [] } = parameters as { properties: object; required?: string[] }
  const inputSchema = fromJsonSchema<Record<string, unknown>>({
    ...parameters,
    properties: { ...properties, protobase_url: { type: 'string', description: 'The workspace address from list_protobase_urls.' } },
    required: [...required, 'protobase_url'],
  })
  return { name, operation, config: { title, description, annotations, inputSchema } }
}

type WorkspaceToolsInput = {
  secret: () => Promise<string>
  /** Receives unexpected failures while serving a call, unless the caller cancelled it. */
  report: (error: unknown) => void
  send?: WorkspaceSend
}

/**
 * Build once at startup. Register the fixed tools on each server the host's mcpHandler creates
 * for an admitted connection. Only a call consults the host, never discovery.
 */
export const workspaceMcpTools = ({ secret, report, send }: WorkspaceToolsInput) => {
  const approvals = workspaceApprovals(secret)
  const tools = [...standardReadTools().map((tool) => routed(tool, 'read')), ...standardWriteTools().map((tool) => routed(tool, 'change'))]
  const directory = {
    description: 'Lists the workspaces chosen for this connection with their address, name, environment and read and change permissions. Use protobase_url on each record or action call.',
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: fromJsonSchema({ type: 'object', properties: {}, additionalProperties: false }),
  }

  const unexpected = (ctx: ServerContext, error: unknown, message: string) => {
    if (!ctx.mcpReq.signal.aborted) report(error)
    return failed(message)
  }

  const list = async (connection: WorkspaceConnection, ctx: ServerContext): Promise<CallToolResult> => {
    try {
      const chosen = await connection.list()
      const rows = chosen.map(({ protobase_url, name, environment, read, change }) => ({ protobase_url, name, environment, read, change }))
      return { content: [{ type: 'text', text: JSON.stringify(rows) }] }
    } catch (error) {
      return unexpected(ctx, error, text(headersLocale(ctx.http?.req?.headers))('directory'))
    }
  }

  const call = async (connection: WorkspaceConnection, { name, operation }: ReturnType<typeof routed>, { protobase_url, ...args }: Record<string, unknown>, ctx: ServerContext) => {
    const locale = headersLocale(ctx.http?.req?.headers)
    const message = text(locale)
    const origin = originOf(protobase_url)
    if (!origin) return failed(message('unknown'))
    try {
      const target = await connection.resolve(origin)
      if (target === 'unknown') return failed(message('unknown'))
      if (target === 'unchosen') return failed(message('unchosen'))
      if (target[operation] !== true) return failed(message(operation))
      const { endpoint } = target
      const url = new URL(endpoint)
      if (url.protocol !== 'https:' || url.username || url.password || /[?#]/.test(endpoint)) return failed(message('directory'))
      const route = { connection: connection.id, origin, endpoint, name, args }
      const answer = await approvals.answer(route, ctx)
      if (!answer) return failed(message('approval'))
      const token = await target.accessToken()
      if (!token) return failed(message('directory'))
      const forms = asksForms(capabilitiesOf(ctx.mcpReq.envelope))
      let result
      try {
        result = await workspaceRequest({ endpoint, token, name, args, answer, forms, locale, signal: ctx.mcpReq.signal }, send)
      } catch (error) {
        return unexpected(ctx, error, message(operation === 'change' ? 'unknownOutcome' : 'unavailable'))
      }
      if (!isInputRequiredResult(result)) return result
      // An app waiting for approval has made no change, even if we cannot wrap its question.
      if (!forms) return failed(message('approval'))
      return await approvals.wrap(route, ctx, result)
    } catch (error) {
      return unexpected(ctx, error, message('directory'))
    }
  }

  return (server: McpServer, connection: WorkspaceConnection) => {
    server.registerTool('list_protobase_urls', directory, (_, ctx) => list(connection, ctx))
    for (const tool of tools) server.registerTool(tool.name, tool.config, (args, ctx) => call(connection, tool, args, ctx))
    return server
  }
}
