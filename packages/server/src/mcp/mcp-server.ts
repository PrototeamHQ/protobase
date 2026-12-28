import { McpServer, type CallToolResult, type Icon, type InputRequiredResult, type ServerContext } from '@modelcontextprotocol/server'
import { checkedTools } from '../assistant/checked-tools'
import { refusalOf } from '../assistant/record-tool-args'
import { isReadOnly } from '../error-handler'
import type { McpTool, BaseToolContext, ToolContext } from '../assistant/tools'
import { ApprovalNeeded } from '../assistant/approval'
import { writesUnasked } from './mcp-approval'
import { toolInput } from './mcp-tool-input'
import type { McpApprovals } from './mcp-approval-store'
import { callHash, callScope, scopeHash } from './mcp-call-hash'
import { inputSchemaMemo } from './mcp-input-schemas'
import { mcpInstructions } from './mcp-instructions'
import { isStatementTimeout, statementTimeoutSlug } from '../statement-timeout'

export type McpServerInput<Context extends BaseToolContext = ToolContext> = {
  /** The name, version, title and icons the server tells clients when they connect, each icon an absolute URL. */
  info: { name: string; version: string; title?: string; icons?: Icon[] }
  /** What the server tells clients about using it when they connect; `mcpInstructions`, on reading records, by default. */
  instructions?: string
  tools: McpTool<Context>[]
  /**
   * What each tool gets as its context, for the caller of the request; `approve` comes from each call's own answers.
   * A `ToolContext`, with the app's records, unless every tool takes a smaller one, such as `BaseToolContext`.
   */
  context: Omit<Context, 'approve'>
  /** Gets the errors a tool throws other than refusals, which the client only sees as a failure. */
  report: (error: unknown) => void
  /** Roles approved without asking. A tool's own forms still ask for input. None by default. */
  rolesWithoutApproval?: readonly string[]
  /** The approvals asked for and not yet answered, `mcpApprovals()` built once for every server the endpoint builds. */
  approvals: McpApprovals
}

const inputSchemaOf = inputSchemaMemo(1000)

const failed: CallToolResult = { content: [{ type: 'text', text: 'The server failed to answer.' }], isError: true }

const refusal = (text: string): CallToolResult => ({ content: [{ type: 'text', text }], isError: true })

// Shaped as a refusal is, so a client tells it apart by its `error` slug rather than by the sentence.
const stopped = (tool: string): CallToolResult => ({
  content: [{ type: 'text', text: JSON.stringify({ error: statementTimeoutSlug, message: `${tool} ran a query longer than its statement timeout, so the database stopped it. Ask for less, such as with a narrower filter or fewer fields.` }) }],
  isError: true,
})

/**
 * An MCP server offering `tools` as MCP tools, each with its JSON Schema, its hints, its `title` and `_meta`, and the
 * text or native result it returns. A tool that throws an `HttpProblem` below 500, or a query error the REST API would answer below 500,
 * refuses the call with `{ error, message }`, unreported; a write the database refused as read-only during a deploy fails
 * the call, unreported; anything else it throws is reported and fails the call, a query
 * the database stopped at its statement timeout with `{ error: 'statement-timeout', message }`. A tool
 * that asks for approval makes the call ask the client's user, and runs again from the start with their answer, which
 * counts only for the call it was asked for, once, while it lasts; for a user holding one of `rolesWithoutApproval` it
 * is approved at once. A tool can also return a form. Each answer comes with the tool's state on the next call.
 */
export const mcpServer = <Context extends BaseToolContext = ToolContext>(input: McpServerInput<Context>) => buildMcpServer(input)

type ExtraTools<Context extends BaseToolContext> = { tools: McpTool<Context>[]; schemaOf: typeof inputSchemaOf }

export const buildMcpServer = <Context extends BaseToolContext>({ info, instructions = mcpInstructions, tools, context, report, rolesWithoutApproval = [], approvals }: McpServerInput<Context>, extra?: ExtraTools<Context>) => {
  // A provider can return an empty list. Keep tools/list available even when no tool registers a handler.
  const server = new McpServer(info, { instructions, ...(extra && { capabilities: { tools: {} } }) })
  const unasked = writesUnasked(rolesWithoutApproval, context.session.user.roles)
  const combined = extra ? [...tools, ...extra.tools] : tools
  checkedTools(combined).forEach((tool, index) => {
    const schemaOf = extra && index >= tools.length ? extra.schemaOf : inputSchemaOf
    const config = {
      description: tool.description,
      inputSchema: schemaOf(tool.parameters),
      ...(tool.title !== undefined && { title: tool.title }),
      ...(tool.annotations && { annotations: tool.annotations }),
      ...(tool._meta && { _meta: tool._meta }),
    }
    const answer = async (args: Record<string, unknown>, ctx: ServerContext): Promise<CallToolResult | InputRequiredResult> => {
      // Bound to the arguments as sent: the tool runs on a copy, so nothing it changes in them changes what is approved.
      const bound = () => {
        const scope = callScope(context.session, ctx.http?.authInfo?.resource)
        return { scope: scopeHash(scope), call: callHash(tool.name, args, scope) }
      }
      const { approve, canAsk, formAnswer, askApproval, askForm } = await toolInput(ctx.mcpReq, approvals, bound, unasked, context.locale)
      const end = new AbortController()
      const http = context.signal
      const signal = AbortSignal.any([ctx.mcpReq.signal, end.signal, ...(http ? [http] : [])])
      try {
        const caller = { ...context, approve, signal, canAsk, formAnswer } as Context
        const result = await tool.run(structuredClone(args), caller)
        if (typeof result === 'string') return { content: [{ type: 'text', text: result }] }
        return 'content' in result ? result : askForm(result)
      } catch (error) {
        if (!(error instanceof ApprovalNeeded)) throw error
        return askApproval(error.request)
      } finally {
        end.abort()
      }
    }
    server.registerTool(tool.name, config, async (args, ctx): Promise<CallToolResult | InputRequiredResult> => {
      try {
        return await answer(args, ctx)
      } catch (error) {
        const refusing = refusalOf(error)
        if (refusing !== undefined) return refusal(refusing)
        // A write during a deploy's write freeze fails as expected, and the client sends it again: nothing to report.
        if (isReadOnly(error)) return failed
        // Whatever else a tool throws stays on the server: the client gets no raw message, but one that names a stopped query.
        report(error)
        return isStatementTimeout(error) ? stopped(tool.name) : failed
      }
    })
  })
  return server
}
