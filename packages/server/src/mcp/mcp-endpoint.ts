import type { Db } from '@protobase/query'
import type { Session } from '../types'
import { mcpApprovals } from './mcp-approval-store'
import type { McpGateInput } from './mcp-gate'
import { mcpHandler } from './mcp-handler'
import { requestToolServer, type McpToolsFor } from './mcp-request-tools'
import { mcpServer, type McpServerInput } from './mcp-server'

export type McpEndpointInput = {
  db: Db
  /** The app's tool providers, asked per request. */
  providers?: McpToolsFor[]
  /** Whether the endpoint leaves out the built-in tools. */
  ownOnly: boolean
  approvals: Parameters<typeof mcpApprovals>[0]
  /** What the server of one request offers, to the caller of `session`. */
  serverInput: (session: Session, request: Request | undefined) => Promise<Omit<McpServerInput, 'approvals'>>
}

/**
 * The app's own MCP endpoint, a handler per address with its own verifier. It brings the MCP SDK, so `createAdmin`
 * imports it with the first MCP request.
 */
export const mcpEndpoint = ({ db, providers, ownOnly, approvals: kept, serverInput }: McpEndpointInput) => {
  const serveTools = providers ? requestToolServer(providers, db, ownOnly) : mcpServer
  const approvals = mcpApprovals(kept)
  const server = async (session: Session, request: Request | undefined) => serveTools({ ...(await serverInput(session, request)), approvals })
  return (gate: McpGateInput) => mcpHandler({ ...gate, server })
}
