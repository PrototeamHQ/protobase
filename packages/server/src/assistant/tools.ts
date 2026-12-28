import type { CallToolResult, ElicitRequestFormParams } from '@modelcontextprotocol/server'
import type { ScopedDb } from '@protobase/query'
import type { AssistantPart, JsonValue, ResourceModel, ViewModel } from '@protobase/schema'
import type { Locale } from '@protobase/schema/internal'
import type { ToolProvider } from '../better-auth/openid-provider/device-access'
import type { ToolActions } from './actions/tool-actions'
import type { ToolComments } from '../comments/tool-comment-types'
import type { Session } from '../types'
import type { ApprovalAnswer, ApprovalRequest } from './approval'
import type { Conversation } from './conversations'
import type { ToolRecords } from './records'

/** The resources a caller may read, each restricted to their fields, with their views. */
export type ReadableResources = { models: ResourceModel[]; views: ViewModel[] }

/** Return this from an MCP tool to ask the person a question before continuing on the next call. */
export type ToolForm = {
  /** The question the client displays. */
  message: string
  /** MCP's form schema, with one property per input. */
  requestedSchema: ElicitRequestFormParams['requestedSchema']
  /** JSON to recover with the answer, up to 16 KiB encoded as UTF-8 and 32 levels deep. */
  state: JsonValue
}

/** A reply to this tool's form on the same call. It grants no approval. */
export type ToolFormAnswer = {
  /** The state the tool returned with its form. */
  state: JsonValue
  /** What the person did with the form. */
  action: 'accept' | 'decline' | 'cancel'
  /** The client's answers, up to 16 KiB of UTF-8 JSON and 32 levels deep. Check the action and validate the values. */
  content?: Record<string, unknown>
}

export type ToolContext = {
  session: Session
  /** The language the user reads, for the texts a tool shows them such as its approvals; English when absent. */
  locale?: Locale
  /** The dock's conversation; absent over MCP. */
  conversation?: Conversation
  /** Adds a part, such as a table of results, to the assistant message the turn is writing. */
  show: (part: AssistantPart) => void
  /** Asks for approval before changing anything, after any forms. The tool runs again with the answer. */
  approve: (request: ApprovalRequest) => Promise<ApprovalAnswer>
  /** Whether this MCP client can show a form. Absent in the dock. */
  canAsk?: boolean
  /** The answer to the last ToolForm, on the retried MCP call only. Absent in the dock. */
  formAnswer?: ToolFormAnswer
  /** The protected API function database for this caller's organization. Use records for resource access rules. MCP only. */
  db?: ScopedDb
  /** Aborted when the client disconnects or this MCP call ends. Absent in the dock. */
  signal?: AbortSignal
  /** The app's resources as the session's user, through their access rules and write hooks. */
  records: ToolRecords
  /** The resources the caller may read, each restricted to their fields, with their views. */
  resources: () => Promise<ReadableResources>
  /** Records' comments as the session's user, which the MCP endpoint gives its tools; absent elsewhere. */
  comments?: ToolComments
  /** The caller's named actions and what runs them, which the MCP endpoint gives its tools; absent elsewhere. */
  actions?: ToolActions
  /** Device sign-in as the calling MCP connection. Absent outside the app's MCP endpoint. */
  openIdProvider?: ToolProvider
}

/** MCP's tool hints, which an MCP client may show or act on; the dock ignores them. */
export type ToolAnnotations = {
  title?: string
  readOnlyHint?: boolean
  destructiveHint?: boolean
  idempotentHint?: boolean
  openWorldHint?: boolean
}

/** What a host's own MCP server can give a tool without app records. */
export type BaseToolContext = Pick<ToolContext, 'session' | 'locale' | 'approve' | 'signal' | 'canAsk' | 'formAnswer'>

/**
 * A function the model may call during a turn. `parameters` is the JSON Schema of its arguments; `run` gets them
 * parsed, checked against the schema over MCP but not in the dock, and returns what the model reads as the result.
 * `run` gets a `ToolContext` unless the tool names a smaller one, such as `BaseToolContext` for a host's MCP server.
 */
export type AssistantTool<Context extends BaseToolContext = ToolContext, Result = string> = {
  name: string
  description: string
  parameters: Record<string, unknown>
  run: (args: Record<string, unknown>, context: Context) => Promise<Result>
  annotations?: ToolAnnotations
  /** MCP's display name for the tool, which `tools/list` gives as is; the dock ignores it. */
  title?: string
  /** MCP's `_meta` for the tool, such as `securitySchemes`, which `tools/list` gives as is; the dock ignores it. */
  _meta?: Record<string, unknown>
}

/** Text, an MCP result passed through as given, or a request for input from the person. */
export type McpToolResult = string | CallToolResult | ToolForm

/** A tool for the MCP endpoint. Tools also used in the dock return text. */
export type McpTool<Context extends BaseToolContext = ToolContext> = AssistantTool<Context, McpToolResult>

/** Define a tool returning text for the dock or MCP, or a native result or form for MCP alone. */
export const defineTool = <Context extends BaseToolContext = ToolContext, Result extends McpToolResult = string>(tool: AssistantTool<Context, Result>) => tool
