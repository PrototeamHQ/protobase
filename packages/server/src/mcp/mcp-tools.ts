import type { Translations } from '@protobase/layout'
import { readRecordTools } from '../assistant/record-tools'
import type { McpTool } from '../assistant/tools'
import { writeRecordTools, type WriteRecordToolsInput } from '../assistant/write-record-tools'
import { batchWriteTool } from '../assistant/batch-write-tool'
import { commentTools } from '../assistant/comment-tools'
import { checkedTools } from '../assistant/checked-tools'
import { getActionTool } from '../assistant/actions/get-action-tool'
import { runActionTool } from '../assistant/actions/run-action-tool'
import { pageTextTool } from '../assistant/page-text/page-text-tool'
import type { SessionFact } from '../shell/session-facts'
import type { McpWrites } from './mcp-writes'
import { workflowReadTools, type WorkflowCatalog } from '../workflows/mcp/workflow-read-tools'
import { workflowWriteTools } from '../workflows/mcp/workflow-write-tools'
import { webhookTools } from '../workflows/mcp/webhook-tools'
import { taskTools } from '../workflows/mcp/task-tools'
import { customStepReadTools, customStepWriteTools, type CustomStepCalls } from '../workflows/mcp/custom-step-tools'

export type McpToolsInput = {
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
  own?: McpTool[]
  /** The app's own texts, which `page_text` reads a screen's `<Trans>` elements in. */
  translations?: Translations
  /** The app's session facts, which `page_text` reads a screen's conditions on `@session.<name>` with. */
  sessionFacts?: Readonly<Record<string, SessionFact>>
}

const writeTools = (input: WriteRecordToolsInput) => [...writeRecordTools(input), batchWriteTool(input), runActionTool(input)]

// The custom steps' calls of the tools that only take up their names.
const notCalled: CustomStepCalls = { test: () => Promise.reject(new Error('Not called')), online: () => Promise.reject(new Error('Not called')), register: () => Promise.reject(new Error('Not called')), mayIssue: () => Promise.reject(new Error('Not called')) }

// When the endpoint serves built-in tools, it reserves every name that turning an option on would offer.
export const builtInNames = () => new Set([...readRecordTools(), getActionTool(), pageTextTool(), ...writeTools({}), ...commentTools({ commented: ['comments'] }, {}), ...workflowReadTools({ types: [], checkWith: () => ({ resources: [], triggers: {} }), readTrace: async () => [] }), ...workflowWriteTools(), ...webhookTools({}, () => Promise.reject(new Error('Not called'))), ...taskTools({}, () => Promise.reject(new Error('Not called'))), ...customStepReadTools(notCalled), ...customStepWriteTools(notCalled)].map((tool) => tool.name))

export const checkBuiltInNames = (builtIn: Set<string>, own: McpTool[]) => {
  const taken = own.find((tool) => builtIn.has(tool.name))
  if (taken) throw new Error(`The MCP tool "${taken.name}" has the name of a built-in MCP tool; give it another name`)
}

/**
 * The MCP endpoint's tools, the same for every caller: the record tools, `get_action` and `page_text`, the write tools and `run_action` when `writes` is on, the comment tools when a resource
 * takes comments, the workflow tools with `workflows`, then the app's own tools. With `ownOnly`, just the app's own tools. They
 * are built once: the MCP server compiles each tool's schema, and a schema object made per request would be compiled again.
 */
export const mcpTools = ({ writes, commented = [], workflows, own = [], ownOnly, translations, sessionFacts }: McpToolsInput): McpTool[] => {
  if (ownOnly) return checkedTools(own)
  checkBuiltInNames(builtInNames(), own)
  const ownTools = checkedTools(own)
  const read = [...readRecordTools(), getActionTool(), pageTextTool(translations, sessionFacts)]
  const limits = writes === false ? false : writes === true || !writes.resources ? {} : { resources: writes.resources }
  const write = limits === false ? [] : writeTools(limits)
  const comments = commentTools({ commented }, limits)
  const flows = workflows ? [...workflowReadTools(workflows), ...(limits === false ? [] : [...workflowWriteTools(limits, workflows), ...webhookTools(limits, workflows.issueWebhook), ...(workflows.answerTask ? taskTools(limits, workflows.answerTask) : []), ...(workflows.customSteps ? customStepWriteTools(workflows.customSteps, limits) : [])])] : []
  return [...read, ...write, ...comments, ...flows, ...ownTools]
}
