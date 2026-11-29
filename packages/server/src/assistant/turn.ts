import type { Session } from '../types'
import { endedCard, type ApprovalAnswer } from './approval'
import type { ModelSettings, ReasoningEffort } from './chat-completions'
import type { PausedTurn } from './conversation-store'
import type { Conversation } from './conversations'
import { closedTurn, waitingCalls } from './paused-turn'
import type { ToolRecords } from './records'
import type { AssistantTool, ReadableResources } from './tools'
import { carryOn } from './turn-steps'

export type TurnOptions = {
  model: ModelSettings
  conversation: Conversation
  session: Session
  /** The system prompt. */
  system: string
  tools?: AssistantTool[]
  /** What tools get as `records`; without it, their calls fail. */
  records?: ToolRecords
  /** What tools get as `resources`; without it, no resources. */
  resources?: () => Promise<ReadableResources>
  /** Model calls in one turn before it stops. Default 8. */
  maxSteps?: number
  /** Gets errors other than the model endpoint's refusals and a read-only database's, which the user only sees as a failure. */
  report?: (error: unknown) => void
  /** Text the model reads before the user's message, such as the page they are on; the transcript keeps it with the message. */
  context?: string
  /** How much a reasoning model thinks before it answers (OpenRouter's `reasoning.effort`); the model's default without it. */
  reasoning?: ReasoningEffort
  /**
   * Marks prompt-cache breakpoints (`cache_control`) on the system prompt, the transcript before this turn and the
   * latest message, so an endpoint that caches on them (OpenRouter, Anthropic) bills the repeated prefix as a cache read.
   * Off by default: an endpoint that does not know the field may refuse it.
   */
  cache?: boolean
  /** The clock a card's expiry is set by. */
  now?: () => Date
}

/**
 * One turn of the chat: adds the user's message, then calls the model with the transcript and the tools, runs the
 * tools it calls and calls it again with their results, until it answers without a tool call. Its text streams into
 * one assistant message, beside the parts tools show; a failure ends the turn with a danger card. A tool that asks for
 * approval (`ToolContext.approve`) shows a card and pauses the turn, which `resumeTurn` goes on with once the user
 * answers; a message sent instead declines the card. The transcript keeps every message as the model read it, so the
 * next turn's request starts with the same prefix; the turn ends by saving the conversation.
 */
export const runTurn = async (options: TurnOptions, text: string) => {
  const { conversation } = options
  const waiting = conversation.paused()
  if (waiting) {
    const { event, messages } = closedTurn(waiting, 'declined')
    conversation.apply(event)
    conversation.remember(...messages)
    conversation.settle()
  }
  conversation.apply({ type: 'message', message: { id: crypto.randomUUID(), from: 'user', parts: [{ type: 'text', id: crypto.randomUUID(), text }] } })
  conversation.apply({ type: 'patch', replying: true })
  conversation.remember({ role: 'user', content: options.context ? `${options.context}\n\n${text}` : text })
  await carryOn(options, { messageId: crypto.randomUUID(), added: [], step: 0 })
}

/**
 * Goes on with the turn that paused for `turn`'s card, once `answer` was claimed (`Conversation.claim`): runs the call
 * that asked again, its `approve` giving the answer, then the calls after it, and calls the model on as `runTurn` does.
 */
export const resumeTurn = async (options: TurnOptions, { turn, answer }: { turn: PausedTurn; answer: ApprovalAnswer }) => {
  const { conversation } = options
  conversation.apply({ type: 'patch', replying: true })
  conversation.apply({ type: 'part', messageId: turn.messageId, part: endedCard(turn.card, answer) })
  await carryOn(options, { messageId: turn.messageId, added: turn.added, step: turn.step, resumed: { calls: waitingCalls(turn), answer } })
}
