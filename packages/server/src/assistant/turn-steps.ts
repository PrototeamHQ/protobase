import type { AssistantPart } from '@protobase/schema'
import { isReadOnly } from '../error-handler'
import { messages } from '../locale/messages'
import { ApprovalNeeded, approvalCard, type ApprovalAnswer } from './approval'
import { withCacheBreakpoints } from './cache-breakpoints'
import { ModelError, streamChatCompletion, type ChatMessage, type ToolCall } from './chat-completions'
import { ConversationMoved } from './conversation-store'
import { noRecords } from './records'
import type { AssistantTool, ReadableResources, ToolContext } from './tools'
import type { TurnOptions } from './turn-options'

const noResources = async (): Promise<ReadableResources> => ({ models: [], views: [] })

const toolResult = async (call: ToolCall, tools: AssistantTool[], context: ToolContext) => {
  const tool = tools.find((entry) => entry.name === call.function.name)
  if (!tool) return `There is no tool named "${call.function.name}".`
  const args: unknown = call.function.arguments ? JSON.parse(call.function.arguments) : {}
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return 'The arguments must be a JSON object.'
  const result = await tool.run(args as Record<string, unknown>, context)
  return typeof result === 'string' ? result : 'Assistant tools must return text.'
}

const turnText = messages('assistant/turn')

const failure = (error: unknown, text: ReturnType<typeof turnText>, report?: (error: unknown) => void) => {
  if (error instanceof ModelError) return error.message
  if (error instanceof SyntaxError) return text('unreadableJson')
  // A write during a deploy's write freeze fails as expected: nothing to report.
  if (!isReadOnly(error)) report?.(error)
  return text('serverFailed')
}

// The request with breakpoints after the system prompt, after the transcript of earlier turns and after its last message.
const marked = (messages: ChatMessage[], before: number, cache: boolean) => (cache ? withCacheBreakpoints(messages, [0, before, messages.length - 1]) : messages)

const defaultTimeoutMs = 600_000

/** Where a turn goes on from: its message, its messages so far and step, and the calls left to run with the answer for the first. */
export type TurnStart = { messageId: string; added: ChatMessage[]; step: number; resumed?: { calls: ToolCall[]; answer: ApprovalAnswer } }

// Runs the turn from `start` until the model answers without a tool call, or a call asks for approval, which pauses it.
export const carryOn = async (options: TurnOptions, start: TurnStart) => {
  const { model, conversation, session, system, tools = [], maxSteps = 8, reasoning, cache = false, locale = 'en', now = () => new Date() } = options
  const { messageId } = start
  const text = turnText(locale)
  const show = (part: AssistantPart) => conversation.apply({ type: 'part', messageId, part })
  // Another request that saved first wins: this turn's records are dropped whole, and the user is asked to send again.
  const saved = () =>
    conversation.save().then(
      () => true,
      (error: unknown) => {
        if (!(error instanceof ConversationMoved)) throw error
        show({ type: 'card', id: `${messageId}-moved`, title: text('movedTitle'), tone: 'danger', body: text('movedBody') })
        return false
      },
    )
  // The answer the resumed call, the first one run, gets: any later call that asks pauses the turn again.
  let answer = start.resumed?.answer
  const approve = async (request: Parameters<ToolContext['approve']>[0]) => {
    if (answer === undefined) throw new ApprovalNeeded(request)
    const given = answer
    answer = undefined
    return given
  }
  const context: ToolContext = { session, conversation, show, approve, records: options.records ?? noRecords, resources: options.resources ?? noResources }
  const specs = tools.map((tool) => ({ type: 'function' as const, function: { name: tool.name, description: tool.description, parameters: tool.parameters } }))
  const earlier = [{ role: 'system' as const, content: system }, ...conversation.transcript()]
  // The turn's messages join the transcript only when it ends well, so a failed turn leaves a valid one.
  const added = [...start.added]

  // Runs `calls`, the last of the model's tool calls in `added`; true when one asked for approval and the turn paused.
  const run = async (calls: ToolCall[], step: number) => {
    for (const call of calls) {
      const result = await toolResult(call, tools, context).catch((error: unknown) => {
        if (!(error instanceof ApprovalNeeded)) throw error
        return error
      })
      // Spent on the first call even when it did not ask, such as one refused before asking.
      answer = undefined
      if (result instanceof ApprovalNeeded) {
        const card = approvalCard(result.request, locale)
        show(card)
        const expiresAt = new Date(now().getTime() + (result.request.timeoutMs ?? defaultTimeoutMs)).toISOString()
        // The call's place among the model's tool calls: one result follows the model's message for each call before it.
        const index = added.length - 1 - added.findLastIndex((message) => message.role === 'assistant')
        conversation.pause({ messageId, card, added: [...added], call: index, step, expiresAt })
        return true
      }
      added.push({ role: 'tool', tool_call_id: call.id, content: result })
    }
    return false
  }

  const steps = async () => {
    const resumed = start.resumed
    // A new turn claims its place in the store before any tool runs, so a turn another request started meanwhile wins
    // before anything changed; a resumed one claimed it with its answer.
    if (!resumed && !(await saved())) return 'moved'
    if (resumed && (await run(resumed.calls, start.step))) return 'paused'
    for (let step = resumed ? start.step + 1 : start.step; step < maxSteps; step++) {
      const part = { type: 'text' as const, id: `${messageId}-${step}`, text: '' }
      const { content, toolCalls, reasoningDetails } = await streamChatCompletion(model, marked([...earlier, ...added], earlier.length - 2, cache), (piece) => {
        part.text += piece
        show({ ...part })
      }, { tools: specs, reasoning })
      added.push({ role: 'assistant', content: content || null, ...(toolCalls.length > 0 && { tool_calls: toolCalls }), ...(reasoningDetails.length > 0 && { reasoning_details: reasoningDetails }) })
      if (toolCalls.length === 0) return 'answered'
      if (await run(toolCalls, step)) return 'paused'
    }
    show({ type: 'text', id: `${messageId}-stopped`, text: text('stopped', { steps: maxSteps }) })
    return 'answered'
  }

  await steps().then(
    (end) => {
      if (end === 'paused' || end === 'moved') return
      conversation.remember(...added)
      if (start.resumed) conversation.settle()
    },
    (error: unknown) => {
      show({ type: 'card', id: `${messageId}-error`, title: text('failedTitle'), tone: 'danger', body: failure(error, text, options.report) })
      if (start.resumed) conversation.settle()
    },
  )
  // Saved before the user may send the next message.
  await saved().finally(() => conversation.apply({ type: 'patch', replying: false }))
}

