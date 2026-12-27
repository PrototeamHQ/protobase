import type { Translations } from '@protobase/layout'
import type { Db } from '@protobase/query'
import { seesAssistant } from '../assistant/assistant-settings'
import { readOnlyQueryTool } from '../assistant/query-tools'
import { readRecordTools } from '../assistant/record-tools'
import type { AssistantTool } from '../assistant/tools'
import { writeRecordTools, type WriteRecordToolsInput } from '../assistant/write-record-tools'
import { batchWriteTool } from '../assistant/batch-write-tool'
import { commentTools } from '../assistant/comment-tools'
import { checkedTools } from '../assistant/checked-tools'
import { getActionTool } from '../assistant/actions/get-action-tool'
import { runActionTool } from '../assistant/actions/run-action-tool'
import { pageTextTool } from '../assistant/page-text/page-text-tool'
import type { SessionFact } from '../shell/session-facts'
import type { Session } from '../types'
import type { McpWrites } from './mcp-writes'
import { workflowReadTools, type WorkflowCatalog } from '../workflows/mcp/workflow-read-tools'
import { workflowWriteTools } from '../workflows/mcp/workflow-write-tools'
import { webhookTools } from '../workflows/mcp/webhook-tools'
import { taskTools } from '../workflows/mcp/task-tools'
import { customStepReadTools, customStepWriteTools, type CustomStepCalls } from '../workflows/mcp/custom-step-tools'

export type McpToolsInput = {
  db: Db
  /** Offers `run_read_only_query` to callers who see the assistant (`admin` or `ai`); it reads outside the access rules. */
  sql: boolean
  /**
   * Offers `create_record`, `update_record`, `delete_record` and `batch_write`, on the listed resources only when given
   * `{ resources }`; each write still needs the caller's role, and their approval in the client unless they hold one of
   * `rolesWithoutApproval`.
   */
  writes: McpWrites
  /**
   * The resources whose records take comments: offers `list_comments` on them, and `add_comment` with writes on, on
   * those of them that `writes` lists when it lists some. None by default.
   */
  commented?: string[]
  /**
   * Offers the workflow tools, for an app with `workflows`: reading workflows, their types and runs, and checking
   * definitions against the app's types; with writes on, `create_workflow`, `update_workflow`, `run_workflow`,
   * `enable_workflow`, `new_webhook_url` and the `send_task_*` answers to waiting Tasks too. With custom steps, reading
   * them and their runners, and with writes on, saving, testing them and making runners.
   * Off by default.
   */
  workflows?: WorkflowCatalog
  /** Only the app's own tools can apply a choice made on the connect page. */
  ownOnly?: boolean
  /** The app's own tools, offered to every caller after the built-in ones. */
  own?: AssistantTool[]
  /** The app's own texts, which `page_text` reads a screen's `<Trans>` elements in. */
  translations?: Translations
  /** The app's session facts, which `page_text` reads a screen's conditions on `@session.<name>` with. */
  sessionFacts?: Readonly<Record<string, SessionFact>>
}

const writeTools = (input: WriteRecordToolsInput) => [...writeRecordTools(input), batchWriteTool(input), runActionTool(input)]

// The custom steps' calls of the tools that only take up their names.
const notCalled: CustomStepCalls = { test: () => Promise.reject(new Error('Not called')), online: () => Promise.reject(new Error('Not called')), register: () => Promise.reject(new Error('Not called')), mayIssue: () => Promise.reject(new Error('Not called')) }

// When the endpoint serves built-in tools, it reserves every name that turning an option on would offer.
const builtInNames = (db: Db) => new Set([...readRecordTools(), getActionTool(), pageTextTool(), ...writeTools({}), ...commentTools({ commented: ['comments'] }, {}), readOnlyQueryTool(db), ...workflowReadTools({ types: [], checkWith: () => ({ resources: [], triggers: {} }), readTrace: async () => [] }), ...workflowWriteTools(), ...webhookTools({}, () => Promise.reject(new Error('Not called'))), ...taskTools({}, () => Promise.reject(new Error('Not called'))), ...customStepReadTools(notCalled), ...customStepWriteTools(notCalled)].map((tool) => tool.name))

/** Check the app's tools alongside the built-in ones at startup. */
const checkedOwnTools = (db: Db, own: AssistantTool[]) => {
  const builtIn = builtInNames(db)
  const taken = own.find((tool) => builtIn.has(tool.name))
  if (taken) throw new Error(`The MCP tool "${taken.name}" has the name of a built-in MCP tool; give it another name`)
  return checkedTools(own)
}

/**
 * The MCP tools for a caller: the record tools, `get_action` and `page_text`, the write tools and `run_action` when `writes` is on, the comment tools when a resource
 * takes comments, the workflow tools with `workflows`, read-only SQL when `sql` is on and the caller sees the
 * assistant, then the app's own tools. With `ownOnly`, just the app's own tools. The
 * tools are built once and only chosen per session: the MCP server compiles each tool's schema, and a schema object made
 * per request would be compiled again.
 */
export const mcpTools = ({ db, sql, writes, commented = [], workflows, own = [], ownOnly, translations, sessionFacts }: McpToolsInput) => {
  if (ownOnly) {
    const tools = checkedTools(own)
    return () => tools
  }
  const ownTools = checkedOwnTools(db, own)
  const read = [...readRecordTools(), getActionTool(), pageTextTool(translations, sessionFacts)]
  const limits = writes === false ? false : writes === true || !writes.resources ? {} : { resources: writes.resources }
  const write = limits === false ? [] : writeTools(limits)
  const comments = commentTools({ commented }, limits)
  const flows = workflows ? [...workflowReadTools(workflows), ...(limits === false ? [] : [...workflowWriteTools(limits, workflows), ...webhookTools(limits, workflows.issueWebhook), ...(workflows.answerTask ? taskTools(limits, workflows.answerTask) : []), ...(workflows.customSteps ? customStepWriteTools(workflows.customSteps, limits) : [])])] : []
  const query = sql ? [readOnlyQueryTool(db)] : []
  return (session: Session): AssistantTool[] => [...read, ...write, ...comments, ...flows, ...(seesAssistant(session.user.roles) ? query : []), ...ownTools]
}
