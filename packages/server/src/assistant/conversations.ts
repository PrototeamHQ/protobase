import type { AssistantEvent, AssistantState } from '@protobase/schema'
import { applyAssistantEvent, emptyAssistantState } from '@protobase/schema/internal'
import type { Session } from '../types'
import { clickedAnswer, type ApprovalAnswer } from './approval'
import type { ChatMessage } from './chat-completions'
import type { ConversationRecord, ConversationStore, PausedTurn } from './conversation-store'
import { closedTurn } from './paused-turn'

export type Conversation = {
  state: () => AssistantState
  apply: (event: AssistantEvent) => void
  /** Calls `listener` with every later event until the returned function is called. */
  subscribe: (listener: (event: AssistantEvent) => void) => () => void
  /** The chat as the model read it, tool calls and their results included, oldest first. */
  transcript: () => readonly ChatMessage[]
  /** Adds messages to the transcript, as they were sent to the model or came from it. */
  remember: (...messages: ChatMessage[]) => void
  /** The turn that waits for the user to answer its card; none while no card waits. */
  paused: () => PausedTurn | undefined
  /** Keeps `turn` as the one waiting for an answer, until it settles; saved by the next save. */
  pause: (turn: PausedTurn) => void
  /** Ends the paused turn once its messages are in the transcript, or are left out of it; saved by the next save. */
  settle: () => void
  /**
   * Claims the answer of button `actionId` on the card of part `partId` in the store at once, so it counts only once
   * whichever process gets the click: the paused turn and the answer, or none when no such card waits.
   * `ConversationMoved` when another request changed the conversation first.
   */
  claim: (partId: string, actionId: string) => Promise<{ turn: PausedTurn; answer: ApprovalAnswer } | undefined>
  /** Appends what changed since the last save to the store, after the records this conversation read and saved. */
  save: () => Promise<void>
}

export type ConversationsOptions = {
  /** Where conversations are kept, and read from at the start of every request. */
  store: ConversationStore
  /** Chat messages the user sees. Default 50. */
  keepMessages?: number
  /**
   * Transcript messages the model reads. Past it, the transcript drops its older half at the next user message, so
   * the prefix a model endpoint caches stays the same for many turns. Default 40.
   */
  keepTranscript?: number
  /** The clock a card's expiry is read by. */
  now?: () => Date
}

// Older messages leave the transcript a whole user turn at a time, so tool calls keep their results.
const remembered = (transcript: ChatMessage[], message: ChatMessage, keep: number) => {
  const next = [...transcript, message]
  if (message.role !== 'user' || next.length <= keep) return next
  return next.slice(next.findIndex((entry, index) => index >= next.length - keep / 2 && entry.role === 'user'))
}

type Hub = Conversation & {
  /** Reads the conversation from the store again, as it is now, and shows it to the open tabs. */
  reload: () => Promise<void>
  /** Whether nothing uses it here: no tab streams its events and no turn runs. */
  idle: () => boolean
}

type HubInput = Required<Omit<ConversationsOptions, 'store'>> & {
  load: () => Promise<ConversationRecord[]>
  append: (position: number, records: ConversationRecord[]) => Promise<void>
  onIdle: () => void
}

const createHub = (records: ConversationRecord[], { load, append, onIdle, keepMessages, keepTranscript, now }: HubInput): Hub => {
  let state = emptyAssistantState
  let transcript: ChatMessage[] = []
  let paused: PausedTurn | undefined
  let claimed = false
  // The records the store holds, which the next append comes after.
  let position = 0
  const listeners = new Set<(event: AssistantEvent) => void>()
  // What the next save appends: the ids of changed messages (all of them after a `state` event), then the other records.
  let replaced = false
  const changed = new Set<string>()
  let unsaved: ConversationRecord[] = []
  let writing = Promise.resolve()
  // How many replies started here, so a reload that read the store before one started keeps nothing it read.
  let replies = 0

  const fold = (event: AssistantEvent) => {
    const next = applyAssistantEvent(state, event)
    state = next.messages.length > keepMessages ? { ...next, messages: next.messages.slice(-keepMessages) } : next
  }
  const remember = (message: ChatMessage) => {
    transcript = remembered(transcript, message, keepTranscript)
  }
  const emit = (event: AssistantEvent) => {
    for (const listener of listeners) listener(event)
  }
  const apply = (event: AssistantEvent) => {
    if (event.type === 'patch' && event.replying === true && !state.replying) replies++
    fold(event)
    if (event.type === 'state') replaced = true
    if (event.type === 'message') changed.add(event.message.id)
    if (event.type === 'part') changed.add(event.messageId)
    emit(event)
    if (idle()) onIdle()
  }
  const idle = () => listeners.size === 0 && !state.replying

  const read = (stored: ConversationRecord[]) => {
    state = emptyAssistantState
    transcript = []
    paused = undefined
    claimed = false
    replaced = false
    changed.clear()
    unsaved = []
    for (const record of stored) {
      if (record.type === 'transcript') remember(record.message)
      else if (record.type === 'paused') [paused, claimed] = [record.turn, false]
      else if (record.type === 'answered') claimed = true
      else if (record.type === 'settled') paused = undefined
      else fold(record)
    }
    state = { ...state, replying: false }
    position = stored.length
    // An answer claimed whose turn never settled: the process running it stopped, or another process still runs it,
    // which this one cannot tell apart. Either way its calls are not run again here, and the model is told it is not
    // known whether they ran. Should the other process still finish, its save then loses to anything saved here first.
    if (paused && claimed) {
      const { event, messages } = closedTurn(paused, 'interrupted')
      fold(event)
      changed.add(event.messageId)
      for (const message of messages) remember(message)
      unsaved.push(...messages.map((message) => ({ type: 'transcript' as const, message })), { type: 'settled' })
      paused = undefined
    }
  }

  // Appends in order, each after the records the store held when it starts; a failed one was its caller's to handle.
  const write = (records: ConversationRecord[]) => {
    const next = async () => {
      if (records.length === 0) return
      await append(position, records)
      position += records.length
    }
    writing = writing.then(next, next)
    return writing
  }

  const pending = (): ConversationRecord[] => {
    const messages: ConversationRecord[] = replaced
      ? [{ type: 'state', state: { messages: state.messages, replying: false } }]
      : state.messages.filter((message) => changed.has(message.id)).map((message) => ({ type: 'message', message }))
    const records = [...messages, ...unsaved]
    replaced = false
    changed.clear()
    unsaved = []
    return records
  }

  read(records)

  return {
    state: () => state,
    apply,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
        if (idle()) onIdle()
      }
    },
    transcript: () => transcript,
    remember: (...messages) => {
      for (const message of messages) remember(message)
      unsaved.push(...messages.map((message) => ({ type: 'transcript' as const, message })))
    },
    paused: () => (claimed ? undefined : paused),
    pause: (turn) => {
      paused = turn
      claimed = false
      unsaved.push({ type: 'paused', turn })
    },
    settle: () => {
      paused = undefined
      claimed = false
      unsaved.push({ type: 'settled' })
    },
    claim: async (partId, actionId) => {
      const turn = paused
      if (!turn || claimed || turn.card.id !== partId) return
      const answer = clickedAnswer(actionId, turn.expiresAt, now())
      if (!answer) return
      // Claimed here before the write, so a second click on this process finds no card either.
      claimed = true
      await write([{ type: 'answered', answer }]).catch((error: unknown) => {
        claimed = false
        throw error
      })
      return { turn, answer }
    },
    save: () => write(pending()),
    reload: async () => {
      const before = replies
      const stored = await load()
      // A reply that started while the store was read owns the conversation and its position.
      if (replies !== before || state.replying) return
      read(stored)
      emit({ type: 'state', state })
    },
    idle,
  }
}

/** The owner of a user's conversations, per tenant. */
export const conversationKey = (session: Session) => JSON.stringify([session.tenant ?? null, session.user.id])

/**
 * Conversations by owner (see `conversationKey`) and id, read from the store at every request that finds no turn
 * running here, so any process serving the app carries a conversation on from what the others saved. A conversation
 * stays in this process's memory only while a tab streams its events from here or a turn runs here, shared by the
 * owner's open tabs.
 */
export const createConversations = ({ store, keepMessages = 50, keepTranscript = 40, now = () => new Date() }: ConversationsOptions) => {
  const hubs = new Map<string, Promise<Hub>>()
  return async (owner: string, id = 'chat'): Promise<Conversation> => {
    const key = JSON.stringify([owner, id])
    const existing = hubs.get(key)
    if (existing) {
      const hub = await existing
      if (!hub.state().replying) await hub.reload()
      return hub
    }
    const load = () => store.load(owner, id)
    const created = load().then((records) => {
      const hub: Hub = createHub(records, {
        load,
        append: (position, records) => store.append(owner, id, position, records),
        onIdle: () => {
          if (hubs.get(key) === created) hubs.delete(key)
        },
        keepMessages,
        keepTranscript,
        now,
      })
      return hub
    })
    // A load that failed is tried again by the next request.
    created.catch(() => hubs.delete(key))
    hubs.set(key, created)
    return created
  }
}
