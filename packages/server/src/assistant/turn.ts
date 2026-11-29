import { endedCard, type ApprovalAnswer } from './approval'
import type { PausedTurn } from './conversation-store'
import { closedTurn, waitingCalls } from './paused-turn'
import type { TurnOptions } from './turn-options'
import { carryOn } from './turn-steps'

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
    const { event, messages } = closedTurn(waiting, 'declined', options.locale)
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
  conversation.apply({ type: 'part', messageId: turn.messageId, part: endedCard(turn.card, answer, options.locale) })
  await carryOn(options, { messageId: turn.messageId, added: turn.added, step: turn.step, resumed: { calls: waitingCalls(turn), answer } })
}
