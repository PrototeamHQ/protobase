import { describe, expect, it } from 'vitest'
import { createConversations } from './conversations'
import { assistantProtocolRoutes } from './protocol-routes'
import { memoryConversationStore } from './testing/memory-conversation-store'

const post = (text: string) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) })

describe('assistantProtocolRoutes', () => {
  it('takes no message or answer while another process runs the turn whose card was answered there', async () => {
    const { store } = memoryConversationStore()
    const card = { type: 'card' as const, id: 'card-1', title: 'Write it?', actions: [{ id: 'approve', label: 'Approve' }] }
    await store.append('ann', 'chat', 0, [
      { type: 'message', message: { id: 'm1', from: 'assistant', parts: [card] } },
      { type: 'paused', turn: { messageId: 'm1', card, added: [], call: 0, step: 0, expiresAt: '2099-01-01T00:00:00.000Z' } },
      { type: 'answered', answer: 'approved', at: new Date().toISOString() },
    ])
    const conversations = createConversations({ store })
    const app = assistantProtocolRoutes({
      authenticate: async () => ({ user: { id: 1, roles: ['admin'] } }),
      allows: () => true,
      conversationOf: () => conversations('ann'),
      onMessage: async () => {},
      onAnswer: async () => {},
    })
    expect((await app.request('/messages', post('Hello'))).status).toBe(409)
    expect((await app.request('/actions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ partId: 'card-1', actionId: 'approve' }) })).status).toBe(409)
  })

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
