import type { AssistantEvent, AssistantCardPart } from '@protobase/schema'
import type { ApprovalAnswer } from './approval'
import type { ChatMessage } from './chat-completions'

/**
 * A turn that stopped to ask the user's approval for a tool call: the card it shows in message `messageId`, the turn's
 * messages so far, the last of them the model's tool calls with the results of those before `call`, and the step it
 * stopped in. An answer to the card runs `call` again with the answer, then the calls after it, and goes on.
 */
export type PausedTurn = {
  messageId: string
  card: AssistantCardPart
  added: ChatMessage[]
  call: number
  step: number
  /** When an answer counts as `expired`, as an ISO timestamp. */
  expiresAt: string
}

/**
 * What a conversation keeps, appended in order: the chat the user sees as `state` and `message` events, the transcript
 * the model read, one `transcript` record per message, exactly as it was sent, and the life of a paused turn: `paused`
 * when it stops, `answered` when an answer is claimed, before the call runs, with when it was, and `settled` once its messages are in
 * the transcript.
 */
export type ConversationRecord =
  | Extract<AssistantEvent, { type: 'state' | 'message' }>
  | { type: 'transcript'; message: ChatMessage }
  | { type: 'paused'; turn: PausedTurn }
  | { type: 'answered'; answer: ApprovalAnswer; at: string }
  | { type: 'settled' }

/** Thrown by `ConversationStore.append` when the position is taken: another request moved the conversation on. */
export class ConversationMoved extends Error {
  constructor() {
    super('The conversation changed since it was read')
  }
}

/**
 * Where conversations live between requests and restarts, by owner (one user, see `conversationKey`) and id. The
 * built-in assistant keeps them in the app's database (`databaseConversationStore`); `fileConversationStore` keeps
 * them in files.
 */
export type ConversationStore = {
  /** The conversation's records in the order they were appended; none for a conversation not started. */
  load: (owner: string, id: string) => Promise<ConversationRecord[]>
  /**
   * Appends `records` after the first `position` records, all or none: `ConversationMoved` when the conversation has
   * more than `position` records by then.
   */
  append: (owner: string, id: string, position: number, records: ConversationRecord[]) => Promise<void>
  /** How many records the conversation has, which open tabs check to see what other processes saved. */
  size: (owner: string, id: string) => Promise<number>
  /** The owner's conversations, the latest changed first. */
  list: (owner: string) => Promise<Array<{ id: string; updatedAt: Date }>>
}
