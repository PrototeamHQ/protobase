import { describe, expect, it } from 'vitest'
import { createConversations } from './conversations'
import { assistantProtocolRoutes } from './protocol-routes'
import { memoryConversationStore } from './testing/memory-conversation-store'

const post = (text: string) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) })

describe('assistantProtocolRoutes', () => {
  it('ends the reply when the backend throws before it returns a promise, so the next message is taken', async () => {
    const conversations = createConversations(memoryConversationStore())
    const messages: string[] = []
    const app = assistantProtocolRoutes({
      authenticate: async () => ({ user: { id: 1, roles: ['admin'] } }),
      allows: () => true,
      conversationOf: () => conversations('ann'),
      onMessage: (message) => {
        messages.push(message.text)
        throw new Error('thrown before any promise')
      },
      onAnswer: async () => {},
      report: () => {},
    })
    expect((await app.request('/messages', post('One'))).status).toBe(202)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect((await app.request('/messages', post('Two'))).status).toBe(202)
    expect(messages).toEqual(['One', 'Two'])
  })
})
