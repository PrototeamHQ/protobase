import type { Db } from '@protobase/query'
import type { McpTool, ToolContext } from '../assistant/tools'
import { requestSchemaMemo } from './mcp-input-schemas'
import { buildMcpServer, type McpServerInput } from './mcp-server'
import { builtInNames, checkBuiltInNames } from './mcp-tools'

type RequestContext = Omit<ToolContext, 'approve' | 'canAsk' | 'formAnswer'>

/** Internal to the served MCP endpoint and may change. */
export type McpToolsFor = (context: RequestContext) => readonly McpTool[] | Promise<readonly McpTool[]>

// Only the convention loader supplies these, never an app setting.
export const mcpToolProviders = Symbol('mcpToolProviders')

export const requestToolServer = (providers: McpToolsFor[], db: Db, ownOnly: boolean) => {
  const reserved = ownOnly ? undefined : builtInNames(db)
  const schemaOf = requestSchemaMemo(1000)
  return async (input: McpServerInput) => {
    const groups = await Promise.all(providers.map(async (toolsFor) => {
      try {
        return await toolsFor(input.context)
      } catch (error) {
        input.report(error)
        return []
      }
    }))
    const tools = groups.flat()
    // The server checks names across the combined list. Also reserve built-ins the caller does not see.
    if (reserved) checkBuiltInNames(reserved, tools)
    return buildMcpServer(input, { tools, schemaOf })
  }
}
