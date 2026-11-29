import { describe, expect, it, vi } from 'vitest'
import type { AssistantMessage } from '@protobase/schema'
import type { ChatMessage } from './chat-completions'
import type { ConversationStore } from './conversation-store'
import { createConversations } from './conversations'
import { memoryConversationStore } from './testing/memory-conversation-store'

const said = (id: string, from: 'user' | 'assistant', text: string): AssistantMessage => ({ id, from, parts: [{ type: 'text', id: `${id}-text`, text }] })
const user = (content: string): ChatMessage => ({ role: 'user', content })
const assistant = (content: string): ChatMessage => ({ role: 'assistant', content })

describe('createConversations', () => {
  it('gives each owner one conversation, the same one to every request while a tab streams it', async () => {
    const conversations = createConversations(memoryConversationStore())
    const [first, again] = await Promise.all([conversations('ann'), conversations('ann')])
    expect(first).toBe(again)
    expect(await conversations('bob')).not.toBe(first)
    const stop = first.subscribe(() => {})
    expect(await conversations('ann')).toBe(first)
    stop()
    expect(await conversations('ann')).not.toBe(first)
  })

  it('keeps a conversation only while a tab streams it or a turn runs, so memory does not grow with the users', async () => {
    const conversations = createConversations(memoryConversationStore())
    const first = await conversations('ann')
    first.apply({ type: 'patch', replying: true })
    expect(await conversations('ann')).toBe(first)
    first.apply({ type: 'patch', replying: false })
    expect(await conversations('ann')).not.toBe(first)
  })

  it('reads the store again at every request while no turn runs here, and shows it to the open tabs', async () => {
    const { store } = memoryConversationStore()
    const [here, elsewhere] = [createConversations({ store }), createConversations({ store })]
    const tab = await here('ann')
    const events: string[] = []
    tab.subscribe((event) => events.push(event.type))
    const other = await elsewhere('ann')
    other.apply({ type: 'message', message: said('m1', 'user', 'Hi') })
    other.remember(user('Hi'))
    await other.save()

    expect(await here('ann')).toBe(tab)
    expect(tab.state().messages).toEqual([said('m1', 'user', 'Hi')])
    expect(tab.transcript()).toEqual([user('Hi')])
    expect(events).toEqual(['state'])

    tab.apply({ type: 'patch', replying: true })
    other.apply({ type: 'message', message: said('m2', 'user', 'Again') })
    await other.save()
    await here('ann')
    expect(tab.state().messages).toHaveLength(1)
  })

  it('shows an open tab what another process saved, checking the store while no turn runs here', async () => {
    const { store } = memoryConversationStore()
    const here = createConversations({ store, checkEveryMs: 5 })
    const tab = await here('ann')
    const events: string[] = []
    const stop = tab.subscribe((event) => events.push(event.type))
    const other = await createConversations({ store })('ann')
    other.apply({ type: 'message', message: said('m1', 'user', 'Hi') })
    await other.save()

    await vi.waitFor(() => expect(tab.state().messages).toEqual([said('m1', 'user', 'Hi')]))
    expect(events).toEqual(['state'])
    stop()
  })

  it('keeps nothing a reload read while a reply started here', async () => {
    const { store } = memoryConversationStore()
    let hold: Promise<void> | undefined
    let reached = () => {}
    const slow: typeof store = {
      ...store,
      load: async (owner, id) => {
        const records = await store.load(owner, id)
        reached()
        await hold
        return records
      },
    }
    const conversations = createConversations({ store: slow })
    const conversation = await conversations('ann')
    conversation.subscribe(() => {})
    let release = () => {}
    hold = new Promise<void>((resolve) => (release = resolve))
    const loaded = new Promise<void>((resolve) => (reached = resolve))
    const reloading = conversations('ann')
    // The reload has read the store, still empty, and waits; a whole reply starts and ends meanwhile.
    await loaded
    conversation.apply({ type: 'patch', replying: true })
    conversation.apply({ type: 'message', message: said('m1', 'user', 'Hi') })
    conversation.remember(user('Hi'))
    await conversation.save()
    conversation.apply({ type: 'patch', replying: false })
    release()
    await reloading

    expect(conversation.state()).toEqual({ messages: [said('m1', 'user', 'Hi')], replying: false })
    expect(conversation.transcript()).toEqual([user('Hi')])
    conversation.apply({ type: 'message', message: said('m2', 'user', 'Again') })
    await conversation.save()
    expect(await store.load('ann', 'chat')).toHaveLength(3)
  })

  it('saves the changed messages and the new transcript, and loads them back after a restart', async () => {
    const { store, appends } = memoryConversationStore()
    const conversation = await createConversations({ store })('ann')
    conversation.apply({ type: 'message', message: said('m1', 'user', 'How many orders?') })
    conversation.apply({ type: 'patch', replying: true })
    conversation.apply({ type: 'part', messageId: 'm2', part: { type: 'text', id: 'p', text: '4' } })
    conversation.apply({ type: 'part', messageId: 'm2', part: { type: 'text', id: 'p', text: '42' } })
    conversation.remember(user('How many orders?'), assistant('42'))
    await conversation.save()
    await conversation.save()

    expect(appends).toEqual([
      [
        { type: 'message', message: said('m1', 'user', 'How many orders?') },
        { type: 'message', message: { id: 'm2', from: 'assistant', parts: [{ type: 'text', id: 'p', text: '42' }] } },
        { type: 'transcript', message: user('How many orders?') },
        { type: 'transcript', message: assistant('42') },
      ],
    ])
    const restarted = await createConversations({ store })('ann')
    expect(restarted.state()).toEqual({ messages: [said('m1', 'user', 'How many orders?'), { id: 'm2', from: 'assistant', parts: [{ type: 'text', id: 'p', text: '42' }] }], replying: false })
    expect(restarted.transcript()).toEqual([user('How many orders?'), assistant('42')])
  })

  it('saves a replaced state whole', async () => {
    const { store, appends } = memoryConversationStore()
    const conversation = await createConversations({ store })('ann')
    conversation.apply({ type: 'message', message: said('m1', 'user', 'Hi') })
    conversation.apply({ type: 'state', state: { messages: [said('m2', 'assistant', 'Fresh start')], replying: true } })
    await conversation.save()
    expect(appends).toEqual([[{ type: 'state', state: { messages: [said('m2', 'assistant', 'Fresh start')], replying: false } }]])
    expect((await createConversations({ store })('ann')).state().messages).toEqual([said('m2', 'assistant', 'Fresh start')])
  })

  it('keeps the last messages of the chat', async () => {
    const conversation = await createConversations({ store: memoryConversationStore().store, keepMessages: 2 })('ann')
    for (const id of ['m1', 'm2', 'm3']) conversation.apply({ type: 'message', message: said(id, 'user', id) })
    expect(conversation.state().messages.map((message) => message.id)).toEqual(['m2', 'm3'])
  })

  it('drops the older half of a long transcript at a user message, so its start stays the same for several turns', async () => {
    const conversation = await createConversations({ store: memoryConversationStore().store, keepTranscript: 6 })('ann')
    const turn = (n: number) => conversation.remember(user(`q${n}`), { role: 'assistant', content: null, tool_calls: [{ id: `c${n}`, type: 'function', function: { name: 'run', arguments: '{}' } }] }, { role: 'tool', tool_call_id: `c${n}`, content: 'rows' }, assistant(`a${n}`))
    turn(1)
    turn(2)
    expect(conversation.transcript()).toHaveLength(8)
    turn(3)
    expect(conversation.transcript().map((message) => message.content)).toEqual(['q3', null, 'rows', 'a3'])
    conversation.remember(user('q4'))
    expect(conversation.transcript()[0]).toEqual(user('q3'))
  })

  it('tries a load that failed again on the next request', async () => {
    let fail = true
    const store: ConversationStore = { load: async () => (fail ? Promise.reject(new Error('disk gone')) : []), append: async () => {}, size: async () => 0, list: async () => [] }
    const conversations = createConversations({ store })
    await expect(conversations('ann')).rejects.toThrow('disk gone')
    fail = false
    await expect(conversations('ann')).resolves.toBeDefined()
  })
})
