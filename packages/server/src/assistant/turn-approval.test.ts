import { describe, expect, it } from 'vitest'
import type { AssistantCardPart } from '@protobase/schema'
import { ConversationMoved } from './conversation-store'
import { createConversations, type Conversation } from './conversations'
import { memoryConversationStore } from './testing/memory-conversation-store'
import { defineTool } from './tools'
import { resumeTurn, runTurn } from './turn'
import type { TurnOptions } from './turn-options'

const sse = (chunks: unknown[]) => new Response([...chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`), 'data: [DONE]\n\n'].join(''), { headers: { 'content-type': 'text/event-stream' } })
const says = (content: string) => () => sse([{ choices: [{ delta: { content } }] }])
const calls = (...names: string[]) => () => sse([{ choices: [{ delta: { tool_calls: names.map((name, index) => ({ index, id: `call-${name}`, type: 'function', function: { name, arguments: '{}' } })) } }] }])

// A fake OpenAI-compatible endpoint: answers each request with the next of `answers`, recording the request bodies.
const fakeModel = (answers: Array<() => Response>) => {
  const bodies: any[] = []
  const fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)))
    const answer = answers.shift()
    if (!answer) throw new Error('The fake model got more requests than answers')
    return answer()
  }) as typeof globalThis.fetch
  return { bodies, fetch }
}

// A write that asks first, recording every run and what `approve` answered.
const writeTool = () => {
  const runs: string[] = []
  const tool = defineTool({
    name: 'write',
    description: 'Writes',
    parameters: { type: 'object' },
    run: async (_args, context) => {
      runs.push('asked')
      const answer = await context.approve({ title: 'Write it?' })
      runs.push(answer)
      return answer === 'approved' ? 'written' : `not written (${answer})`
    },
  })
  return { tool, runs }
}
const countTool = defineTool({ name: 'count', description: 'Counts', parameters: { type: 'object' }, run: async () => '42' })

// Two processes on one store: each has conversations of its own.
const setup = (answers: Array<() => Response>, clock = { now: new Date('2026-11-29T12:00:00Z') }) => {
  const model = fakeModel(answers)
  const { store, appends } = memoryConversationStore()
  const write = writeTool()
  const processes = [0, 1].map(() => createConversations({ store, now: () => clock.now }))
  const options = (conversation: Conversation): TurnOptions => ({
    model: { baseUrl: 'http://localhost:11434/v1', apiKey: 'key', model: 'test', fetch: model.fetch },
    conversation,
    session: { user: { id: 1, roles: ['admin'] } },
    system: 'You answer.',
    tools: [countTool, write.tool],
    now: () => clock.now,
  })
  return { model, appends, write, processes, options, clock }
}

const cardOf = (conversation: Conversation) => conversation.state().messages.flatMap((message) => message.parts).find((part): part is AssistantCardPart => part.type === 'card')

describe('a tool call that asks for approval', () => {
  it('pauses the turn with a card, saved with the turn so far, and runs nothing more', async () => {
    const { model, appends, write, processes, options } = setup([calls('count', 'write')])
    const conversation = await processes[0]!('ann')
    await runTurn(options(conversation), 'Write it')

    expect(model.bodies).toHaveLength(1)
    expect(write.runs).toEqual(['asked'])
    expect(conversation.state().replying).toBe(false)
    expect(cardOf(conversation)).toMatchObject({ title: 'Write it?', actions: [{ id: 'approve' }, { id: 'reject' }] })
    expect(conversation.transcript()).toEqual([{ role: 'user', content: 'Write it' }])
    expect(conversation.paused()).toMatchObject({ call: 1, step: 0, expiresAt: '2026-11-29T12:10:00.000Z', added: [{ role: 'assistant' }, { role: 'tool', tool_call_id: 'call-count', content: '42' }] })
    // The user's message claims the turn's place first; the card and the paused turn follow when it pauses.
    expect(appends.map((records) => records.map((record) => record.type))).toEqual([['message', 'transcript'], ['message', 'paused']])
  })

  it('goes on in another process once the user approves there, running the call again with the answer', async () => {
    const { model, write, processes, options } = setup([calls('count', 'write'), says('Done.')])
    await runTurn(options(await processes[0]!('ann')), 'Write it')
    const other = await processes[1]!('ann')
    const card = cardOf(other)!

    const answered = await other.claim(card.id, 'approve')
    expect(answered?.answer).toBe('approved')
    await resumeTurn(options(other), answered!)

    expect(write.runs).toEqual(['asked', 'asked', 'approved'])
    expect(model.bodies[1].messages.slice(1)).toEqual([
      { role: 'user', content: 'Write it' },
      { role: 'assistant', content: null, tool_calls: [expect.objectContaining({ id: 'call-count' }), expect.objectContaining({ id: 'call-write' })] },
      { role: 'tool', tool_call_id: 'call-count', content: '42' },
      { role: 'tool', tool_call_id: 'call-write', content: 'written' },
    ])
    expect(cardOf(other)).toMatchObject({ note: 'Approved.' })
    expect(cardOf(other)).not.toHaveProperty('actions')
    expect(other.paused()).toBeUndefined()
    const first = await processes[0]!('ann')
    expect(first.transcript().map((message) => message.content)).toEqual(['Write it', null, '42', 'written', 'Done.'])
    expect(first.state().messages.at(-1)?.parts.at(-1)).toMatchObject({ type: 'text', text: 'Done.' })
  })

  it('takes one answer only: a second click, in either process, finds no card or loses to the first', async () => {
    const { processes, options } = setup([calls('write')])
    await runTurn(options(await processes[0]!('ann')), 'Write it')
    const [a, b] = [await processes[0]!('ann'), await processes[1]!('ann')]
    const id = cardOf(a)!.id
    expect(await a.claim(id, 'approve')).toBeDefined()
    expect(await a.claim(id, 'approve')).toBeUndefined()
    await expect(b.claim(id, 'reject')).rejects.toBeInstanceOf(ConversationMoved)
    expect(await (await processes[1]!('ann')).claim(id, 'reject')).toBeUndefined()
  })

  it('spends the answer on the call that asked, so a later call in the turn asks for its own', async () => {
    const { model, write, processes, options } = setup([calls('write', 'write')])
    const conversation = await processes[0]!('ann')
    await runTurn(options(conversation), 'Write twice')
    const answered = await conversation.claim(cardOf(conversation)!.id, 'approve')
    await resumeTurn(options(conversation), answered!)
    expect(write.runs).toEqual(['asked', 'asked', 'approved', 'asked'])
    expect(conversation.paused()).toMatchObject({ call: 1 })
    expect(model.bodies).toHaveLength(1)
  })

  it('answers expired past the timeout, and finds no card for another part or button', async () => {
    const { write, processes, options, clock } = setup([calls('write'), says('It expired.')])
    const conversation = await processes[0]!('ann')
    await runTurn(options(conversation), 'Write it')
    const id = cardOf(conversation)!.id
    expect(await conversation.claim('another-card', 'approve')).toBeUndefined()
    expect(await conversation.claim(id, 'maybe')).toBeUndefined()

    clock.now = new Date('2026-11-29T12:10:00Z')
    const answered = await conversation.claim(id, 'approve')
    expect(answered?.answer).toBe('expired')
    await resumeTurn(options(conversation), answered!)
    expect(write.runs).toEqual(['asked', 'asked', 'expired'])
    expect(cardOf(conversation)).toMatchObject({ note: 'Not answered in time. Nothing ran.' })
  })

  it('is declined by a message sent instead, which the model reads after the calls that did not run', async () => {
    const { model, write, processes, options } = setup([calls('write', 'count'), says('Hello.')])
    await runTurn(options(await processes[0]!('ann')), 'Write it')
    const conversation = await processes[0]!('ann')
    await runTurn(options(conversation), 'Never mind')

    expect(write.runs).toEqual(['asked'])
    const notRun = 'Not run: the user sent a new message instead of answering the approval.'
    expect(model.bodies[1].messages.slice(2)).toEqual([
      { role: 'assistant', content: null, tool_calls: [expect.objectContaining({ id: 'call-write' }), expect.objectContaining({ id: 'call-count' })] },
      { role: 'tool', tool_call_id: 'call-write', content: notRun },
      { role: 'tool', tool_call_id: 'call-count', content: notRun },
      { role: 'user', content: 'Never mind' },
    ])
    expect(cardOf(conversation)).toMatchObject({ note: 'Not answered before the next message. Nothing ran.' })
    expect((await processes[1]!('ann')).paused()).toBeUndefined()
  })

  it('counts as running in the process that took the answer until its lease passes', async () => {
    const { processes, options, clock } = setup([calls('write')])
    const conversation = await processes[0]!('ann')
    await runTurn(options(conversation), 'Write it')
    await conversation.claim(cardOf(conversation)!.id, 'approve')

    clock.now = new Date('2026-11-29T12:09:59Z')
    const other = await processes[1]!('ann')
    expect(other.answeredElsewhere()).toBe(true)
    expect(other.paused()).toBeUndefined()
    expect(cardOf(other)).toMatchObject({ note: 'Approved.' })
    expect(other.transcript().at(-1)).toEqual({ role: 'user', content: 'Write it' })
  })

  it('never runs again once its answer was claimed and the process stopped before the result was saved', async () => {
    const { write, processes, options, clock } = setup([calls('write'), says('Checked.')])
    const conversation = await processes[0]!('ann')
    await runTurn(options(conversation), 'Write it')
    await conversation.claim(cardOf(conversation)!.id, 'approve')

    clock.now = new Date('2026-11-29T12:10:00Z')
    const restarted = await processes[1]!('ann')
    expect(restarted.answeredElsewhere()).toBe(false)
    expect(restarted.paused()).toBeUndefined()
    expect(cardOf(restarted)).toMatchObject({ note: 'Answered, but the server stopped before the result was saved.' })
    expect(restarted.transcript().at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'call-write', content: expect.stringContaining('whether this call ran is not known') })
    await runTurn(options(restarted), 'Did it run?')
    expect(write.runs).toEqual(['asked'])
    expect((await processes[0]!('ann')).transcript().map((message) => message.role)).toEqual(['user', 'assistant', 'tool', 'user', 'assistant'])
  })
})

describe('a turn saved after another process moved the conversation on', () => {
  it('runs no tool when another request took its place first', async () => {
    const { model, write, processes, options } = setup([calls('write')])
    const [a, b] = [await processes[0]!('ann'), await processes[1]!('ann')]
    await runTurn(options(b), 'Write it')
    await runTurn(options(a), 'Write it too')
    expect(model.bodies).toHaveLength(1)
    expect(write.runs).toEqual(['asked'])
    expect(a.state().messages.at(-1)?.parts.at(-1)).toMatchObject({ type: 'card', title: 'The conversation went on elsewhere' })
  })

  it('keeps nothing of the turn and says so', async () => {
    const { processes, options } = setup([says('First.'), says('Second.')])
    const [a, b] = [await processes[0]!('ann'), await processes[1]!('ann')]
    await runTurn(options(b), 'From b')
    await runTurn(options(a), 'From a')
    expect(a.state().messages.at(-1)?.parts.at(-1)).toMatchObject({ type: 'card', title: 'The conversation went on elsewhere' })
    expect((await processes[0]!('ann')).transcript().map((message) => message.content)).toEqual(['From b', 'First.'])
  })
})
