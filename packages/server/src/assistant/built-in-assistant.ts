import type { Db } from '@protobase/query'
import { withoutAppPlugins } from '../better-auth/store/store-db'
import type { Meta } from '../meta'
import type { Authenticator, Session } from '../types'
import { appContext } from './app-context'
import { checkedTools } from './checked-tools'
import { seesAssistant } from './assistant-settings'
import { openRouterUrl } from './model-settings'
import type { ModelSettings } from './chat-completions'
import { databaseConversationStore } from './conversation-table/database-conversation-store'
import { conversationKey, createConversations, type Conversation } from './conversations'
import { assistantProtocolRoutes } from './protocol-routes'
import { batchWriteTool } from './batch-write-tool'
import { readableResources } from './readable-resources'
import { readRecordTools } from './record-tools'
import type { ToolRecords } from './records'
import type { AssistantTool } from './tools'
import { writeRecordTools } from './write-record-tools'
import { resumeTurn, runTurn } from './turn'
import type { TurnOptions } from './turn-options'

export type BuiltInAssistantInput = {
  model: ModelSettings
  /** How often a process with an open chat checks the store for what other processes saved. Default 2 seconds. */
  checkEveryMs?: number
  db: Db
  meta: Meta
  authenticate: Authenticator
  /** The app's own tools, offered after the built-in ones. */
  tools?: AssistantTool[]
  /** What tools get as `records` for the session of a turn. */
  records?: (session: Session) => ToolRecords
  report?: (error: unknown) => void
}

const pageContext = (page: string | undefined) => page && `The user is on the page ${page} of the app (/<resource> lists records, /<resource>/<key> shows one).`

/**
 * Protobase's own assistant: answers questions about the app, reads its records and proposes changes the user
 * approves, both as the user through the REST API's rules, with the app's own tools besides, for callers with the `admin` or `ai` role. Made only of
 * the exported building blocks and its prompt, which describes what the caller may see of the app. Conversations are
 * kept in the assistant schema of the app's database, which every process serving the app shares. On OpenRouter it
 * caches the prompt and asks for little reasoning.
 */
export const builtInAssistant = ({ model, checkEveryMs, db, meta, authenticate, tools: appTools = [], records, report }: BuiltInAssistantInput) => {
  if (checkEveryMs !== undefined && !(Number.isInteger(checkEveryMs) && checkEveryMs > 0)) throw new Error('options.assistant.checkEveryMs must be a whole number of milliseconds above 0')
  const conversations = createConversations({ store: databaseConversationStore(withoutAppPlugins(db, 'the conversations of every organization are in one table')), ...(checkEveryMs !== undefined && { checkEveryMs }), ...(report && { report }) })
  const tools = checkedTools([...readRecordTools(), ...writeRecordTools(), batchWriteTool(), ...appTools])
  const onOpenRouter = model.baseUrl === openRouterUrl
  const turnOptions = async (session: Session, conversation: Conversation, page?: string): Promise<TurnOptions> => {
    const { body } = await meta.forCaller(session)
    return {
      model,
      conversation,
      session,
      system: appContext(body.resources, body.views),
      tools,
      ...(records && { records: records(session) }),
      resources: () => readableResources(meta, session),
      report,
      ...(page && { context: pageContext(page) }),
      ...(onOpenRouter && { cache: true, reasoning: 'low' as const }),
    }
  }
  return assistantProtocolRoutes({
    authenticate,
    allows: (session) => seesAssistant(session.user.roles),
    conversationOf: (session) => conversations(conversationKey(session)),
    report,
    onMessage: async ({ text, page }, session, conversation) => {
      await runTurn(await turnOptions(session, conversation, page), text)
    },
    onAnswer: async (answered, session, conversation) => {
      await resumeTurn(await turnOptions(session, conversation), answered)
    },
  })
}
