import type { AssistantEvent } from '@protobase/schema'
import type { Locale } from '@protobase/schema/internal'
import { endedCard } from './approval'
import type { ChatMessage } from './chat-completions'
import type { PausedTurn } from './conversation-store'

// What the model reads, in English as every tool result.
const results: Record<'declined' | 'interrupted', string> = {
  declined: 'Not run: the user sent a new message instead of answering the approval.',
  interrupted: 'The server stopped after the user answered and before the result was saved, so whether this call ran is not known.',
}

/** The tool calls of the turn's last model message that have no result yet, the one that asked first. */
export const waitingCalls = (turn: PausedTurn) => {
  const asked = turn.added.findLast((message): message is Extract<ChatMessage, { role: 'assistant' }> => message.role === 'assistant')
  return (asked?.tool_calls ?? []).slice(turn.call)
}

/**
 * A paused turn closed without running its waiting calls: the card's event, and the turn's messages with a result for
 * each waiting call that says why it did not run, so the transcript stays one the model accepts.
 */
export const closedTurn = (turn: PausedTurn, end: 'declined' | 'interrupted', locale: Locale = 'en'): { event: AssistantEvent & { type: 'part' }; messages: ChatMessage[] } => ({
  event: { type: 'part', messageId: turn.messageId, part: endedCard(turn.card, end, locale) },
  messages: [...turn.added, ...waitingCalls(turn).map((call): ChatMessage => ({ role: 'tool', tool_call_id: call.id, content: results[end] }))],
})
