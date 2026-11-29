import type { AssistantEvent, AssistantState } from '@protobase/schema'
import { applyAssistantEvent, emptyAssistantState } from '@protobase/schema/internal'
import type { Session } from '../types'
import { clickedAnswer, endedCard, type ApprovalAnswer } from './approval'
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
  /** Whether another process runs the turn whose card it took an answer for, as the answer's lease has not passed. */
  answeredElsewhere: () => boolean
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
  /** The clock a card's expiry and an answer's lease are read by. */
  now?: () => Date
  /**
   * How long after an answer was claimed its turn counts as running in the process that claimed it. Past it, a turn
   * that never settled counts as stopped. Default 10 minutes.
   */
  answerLeaseMs?: number
  /** How often a process with an open tab checks the store for records other processes saved. Default 2 seconds. */
  checkEveryMs?: number
  /** Gets errors of those checks. */
  report?: (error: unknown) => void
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

type HubInput = Required<Omit<ConversationsOptions, 'store' | 'report'>> & {
  report?: (error: unknown) => void
  load: () => Promise<ConversationRecord[]>
  size: () => Promise<number>
  append: (position: number, records: ConversationRecord[]) => Promise<void>
  onIdle: () => void
}

const createHub = (records: ConversationRecord[], { load, size, append, onIdle, report, keepMessages, keepTranscript, now, answerLeaseMs, checkEveryMs }: HubInput): Hub => {
  let state = emptyAssistantState
  let transcript: ChatMessage[] = []
  let paused: PausedTurn | undefined
  let claimed = false
  let claimedAt = 0
  let claimedAnswer: ApprovalAnswer = 'expired'
  let elsewhere = false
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

  // While a tab streams from here and no turn runs here, records another process saves are read in, at a fixed interval.
  let timer: ReturnType<typeof setInterval> | undefined
  let checking = false
  const check = async () => {
    if (checking || state.replying) return
    checking = true
    try {
      if ((await size()) !== position) await reload()
    } finally {
      checking = false
    }
  }
  const watch = () => {
    if (timer || listeners.size === 0) return
    timer = setInterval(() => void check().catch((error: unknown) => report?.(error)), checkEveryMs)
    timer.unref?.()
  }
  const unwatch = () => {
    if (listeners.size > 0) return
    clearInterval(timer)
    timer = undefined
  }

  const read = (stored: ConversationRecord[]) => {
    state = emptyAssistantState
    transcript = []
    paused = undefined
    claimed = false
    elsewhere = false
    replaced = false
    changed.clear()
    unsaved = []
    for (const record of stored) {
      if (record.type === 'transcript') remember(record.message)
      else if (record.type === 'paused') [paused, claimed] = [record.turn, false]
      else if (record.type === 'answered') [claimed, claimedAt, claimedAnswer] = [true, Date.parse(record.at), record.answer]
      else if (record.type === 'settled') paused = undefined
      else fold(record)
    }
    state = { ...state, replying: false }
    position = stored.length
    // An answer claimed whose turn never settled, within its lease: the process that claimed it still runs the turn,
    // so the card shows the answer and this process takes no message until that turn saved or the lease passed.
    if (paused && claimed && now().getTime() - claimedAt < answerLeaseMs) {
      fold({ type: 'part', messageId: paused.messageId, part: endedCard(paused.card, claimedAnswer) })
      elsewhere = true
      return
    }
    // Past its lease: the process running it stopped. Its calls are not run again, and the model is told it is not
    // known whether they ran. Should that process still finish, its save loses to anything saved here first.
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

  // Reads the conversation from the store again, as it is now, and shows it to the open tabs.
  const reload = async () => {
    const before = replies
    const stored = await load()
    // A reply that started while the store was read owns the conversation and its position.
    if (replies !== before || state.replying) return
    read(stored)
    emit({ type: 'state', state })
  }

  read(records)

  return {
    state: () => state,
    apply,
    subscribe: (listener) => {
      listeners.add(listener)
      watch()
      return () => {
        listeners.delete(listener)
        unwatch()
        if (idle()) onIdle()
      }
    },
    transcript: () => transcript,
    answeredElsewhere: () => elsewhere,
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
      await write([{ type: 'answered', answer, at: now().toISOString() }]).catch((error: unknown) => {
        claimed = false
        throw error
      })
      return { turn, answer }
    },
    save: () => write(pending()),
    reload,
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
export const createConversations = ({ store, keepMessages = 50, keepTranscript = 40, now = () => new Date(), answerLeaseMs = 600_000, checkEveryMs = 2000, report }: ConversationsOptions) => {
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
        size: () => store.size(owner, id),
        append: (position, records) => store.append(owner, id, position, records),
        onIdle: () => {
          if (hubs.get(key) === created) hubs.delete(key)
        },
        keepMessages,
        keepTranscript,
        now,
        answerLeaseMs,
        checkEveryMs,
        ...(report && { report }),
      })
      return hub
    })
    // A load that failed is tried again by the next request.
    created.catch(() => hubs.delete(key))
    hubs.set(key, created)
    return created
  }
}
