import { isSpecType } from '@modelcontextprotocol/server'
import type { Db } from '@protobase/query'
import { checkedTools } from '../assistant/checked-tools'
import { refusalOf } from '../assistant/record-tool-args'
import type { McpTool, ToolContext } from '../assistant/tools'
import { isReadOnly } from '../error-handler'
import { requestSchemaMemo } from './mcp-input-schemas'
import { buildMcpServer, type McpServerInput } from './mcp-server'
import { builtInNames, checkBuiltInNames } from './mcp-tools'

type RequestContext = Omit<ToolContext, 'approve' | 'canAsk' | 'formAnswer'>

/**
 * Internal to the served MCP endpoint and may change. A name must always mean the same action.
 * Put what it acts on in the arguments, since approvals and form answers bind to the name and arguments.
 */
export type McpToolsFor = (context: RequestContext) => readonly McpTool[] | Promise<readonly McpTool[]>

// Only the convention loader supplies these, never an app setting.
export const mcpToolProviders = Symbol('mcpToolProviders')

const providerTimeoutMs = 5_000

// Stop waiting even for a provider that ignores its signal.
const loadTools = async (toolsFor: McpToolsFor, context: RequestContext) => {
  context.signal?.throwIfAborted()
  const deadline = new AbortController()
  const signal = context.signal ? AbortSignal.any([context.signal, deadline.signal]) : deadline.signal
  const timer = setTimeout(() => deadline.abort(new Error(`MCP tool provider timed out after ${providerTimeoutMs} ms`)), providerTimeoutMs)
  let stop: () => void
  const stopped = new Promise<never>((_, reject) => { stop = () => reject(signal.reason) })
  signal.addEventListener('abort', stop!)
  try {
    return await Promise.race([stopped, toolsFor({ ...context, signal })])
  } finally {
    signal.removeEventListener('abort', stop!)
    clearTimeout(timer)
  }
}

export const requestToolServer = (providers: McpToolsFor[], db: Db, ownOnly: boolean) => {
  const reserved = ownOnly ? undefined : builtInNames(db)
  const schemaOf = requestSchemaMemo(1000)
  return async (input: McpServerInput) => {
    const { server, register } = buildMcpServer(input, true)
    const groups = await Promise.allSettled(providers.map((toolsFor) => loadTools(toolsFor, input.context)))
    // Register in declaration order. An unusable list must leave no tools or names taken by that provider.
    for (const group of groups) {
      if (input.context.signal?.aborted) break
      if (group.status === 'rejected') {
        if (refusalOf(group.reason) === undefined && !isReadOnly(group.reason)) input.report(group.reason)
        continue
      }
      const added = []
      try {
        if (!Array.isArray(group.value)) throw new Error('An MCP tool provider must return an array of tools')
        const tools = checkedTools([...group.value])
        if (reserved) checkBuiltInNames(reserved, tools)
        for (const tool of tools) {
          const { name, description, title, annotations, _meta, parameters, run } = tool
          if (typeof run !== 'function' || !isSpecType.Tool({ name, description, title, annotations, _meta, inputSchema: parameters })) throw new Error(`Invalid MCP tool "${name}": expected a handler and an object input schema`)
          // The SDK serializes this metadata only on tools/list.
          JSON.stringify(_meta)
          added.push(register(tool, schemaOf))
        }
      } catch (error) {
        for (const tool of added) tool.remove()
        input.report(error)
      }
    }
    return server
  }
}
