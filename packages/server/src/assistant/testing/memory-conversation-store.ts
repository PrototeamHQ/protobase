import { ConversationMoved, type ConversationRecord, type ConversationStore } from '../conversation-store'

/** A conversation store in this process's memory, for tests: it checks positions as the database store does, and records every append. */
export const memoryConversationStore = () => {
  const conversations = new Map<string, ConversationRecord[]>()
  const appends: ConversationRecord[][] = []
  const store: ConversationStore = {
    load: async (owner, id) => structuredClone(conversations.get(`${owner}/${id}`) ?? []),
    append: async (owner, id, position, records) => {
      if (records.length === 0) return
      const stored = conversations.get(`${owner}/${id}`) ?? []
      if (stored.length !== position) throw new ConversationMoved()
      appends.push(records)
      conversations.set(`${owner}/${id}`, [...stored, ...structuredClone(records)])
    },
    list: async () => [],
  }
  return { store, appends }
}
