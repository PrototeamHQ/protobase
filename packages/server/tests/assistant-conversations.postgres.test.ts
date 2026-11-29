import { Kysely, PostgresDialect, sql } from 'kysely'
import { describe, expect, it, vi } from 'vitest'
import { f, resource, type AssistantEvent, type AssistantState } from '@protobase/schema'
import { applyAssistantEvent, emptyAssistantState, readEventStream } from '@protobase/schema/internal'
import { createAdmin } from '../src/create-admin'
import { ConversationMoved, type ConversationRecord } from '../src/assistant/conversation-store'
import { databaseConversationStore } from '../src/assistant/conversation-table/database-conversation-store'
import { assistantSchemaSql } from '../src/schema-modules/feature-schemas-sql'
import { as, json, testAuthenticator } from '../../../test-support/server'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../../test-support/postgres-database'

// Two processes serving one app on one database: each instance here has a pool of its own, as each process would, and
// a conversation started on one goes on on the other through the assistant schema's records table.
vi.setConfig({ testTimeout: 60_000 })

const ready = await postgresTemplateReady('empty')

const tasks = resource('tasks')
  .table('tasks')
  .fields({ id: f.integer().readOnly(), title: f.text() })
  .primaryKey((r) => r.id)

// A fake OpenAI-compatible endpoint both instances call: answers each request with the next of `answers`.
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
const sse = (chunk: unknown) => new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } })
const says = (content: string) => () => sse({ choices: [{ delta: { content } }] })
const proposes = (statement: string) => () => sse({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call-write', type: 'function', function: { name: 'propose_write_query', arguments: JSON.stringify({ sql: statement }) } }] } }] })

// One serving process: an admin on a pool of its own on `store`.
const instance = (store: PostgresDatabase, fetch: typeof globalThis.fetch) => {
  const db = new Kysely<any>({ dialect: new PostgresDialect({ pool: store.pool({ max: 5 }) }) })
  return createAdmin({ resources: [tasks], db, authenticate: testAuthenticator, options: { assistant: { apiKey: 'key', baseUrl: 'http://localhost:11434/v1', model: 'test', fetch } } })
}
type Instance = ReturnType<typeof instance>

// Follows an instance's event stream until `until` holds for the state it folds.
const watch = async (app: Instance) => {
  const response = await app.request('/api/assistant/events', { headers: as(1, 'admin') })
  const controller = new AbortController()
  let state = emptyAssistantState
  const waiting: Array<{ until: (state: AssistantState) => boolean; resolve: () => void }> = []
  void readEventStream(response.body!, (data) => {
    state = applyAssistantEvent(state, JSON.parse(data) as AssistantEvent)
    for (const entry of waiting.filter((item) => item.until(state))) {
      waiting.splice(waiting.indexOf(entry), 1)
      entry.resolve()
    }
  }, controller.signal)
  return {
    state: () => state,
    until: (until: (state: AssistantState) => boolean) => (until(state) ? Promise.resolve() : new Promise<void>((resolve) => waiting.push({ until, resolve }))),
    stop: () => controller.abort(),
  }
}

// One message through `app`, followed on its stream until the reply ended with `count` messages in the chat.
const send = async (app: Instance, text: string, count: number) => {
  const stream = await watch(app)
  expect((await app.request('/api/assistant/messages', json({ text }, as(1, 'admin')))).status).toBe(202)
  await stream.until((state) => state.messages.length === count && !state.replying)
  stream.stop()
  return stream.state()
}

const texts = (state: AssistantState) => state.messages.map((message) => message.parts.map((part) => (part.type === 'text' ? part.text : part.type)).join(' '))
const cardOf = (state: AssistantState) => state.messages.at(-1)?.parts.find((part) => part.type === 'card')

const setup = async () => {
  const store = await openPostgresDatabase('empty')
  await store.exec(`create table tasks (id integer generated always as identity primary key, title text not null);\n${assistantSchemaSql()}`)
  return store
}

describe.runIf(ready)('databaseConversationStore', () => {
  it('appends at a position once, loads in order and lists an owner’s conversations, the latest changed first', async () => {
    const store = await setup()
    const [a, b] = [0, 1].map(() => databaseConversationStore(new Kysely<any>({ dialect: new PostgresDialect({ pool: store.pool({ max: 2 }) }) })))
    const record = (content: string): ConversationRecord => ({ type: 'transcript', message: { role: 'user', content } })
    await a!.append('ann', 'older', 0, [record('one'), record('two')])
    await expect(b!.append('ann', 'older', 1, [record('late')])).rejects.toBeInstanceOf(ConversationMoved)
    await b!.append('ann', 'older', 2, [record('three')])
    await b!.append('ann', 'newer', 0, [record('hi')])
    await b!.append('bob', 'theirs', 0, [record('hi')])
    expect(await a!.load('ann', 'older')).toEqual([record('one'), record('two'), record('three')])
    expect(await a!.size('ann', 'older')).toBe(3)
    expect(await a!.size('ann', 'none')).toBe(0)
    expect((await a!.list('ann')).map((entry) => entry.id)).toEqual(['newer', 'older'])
  })
})

describe.runIf(ready)('the assistant on two instances on one database', () => {
  it('carries a conversation on whichever instance a message reaches, with its whole history', async () => {
    const store = await setup()
    const model = fakeModel([says('Hello from a.'), says('Hello from b.'), says('Back on a.')])
    const [a, b] = [instance(store, model.fetch), instance(store, model.fetch)]

    await send(a, 'Hi a', 2)
    const onB = await send(b, 'Hi b', 4)
    expect(texts(onB)).toEqual(['Hi a', 'Hello from a.', 'Hi b', 'Hello from b.'])
    expect(model.bodies[1].messages.slice(1)).toEqual([
      { role: 'user', content: 'Hi a' },
      { role: 'assistant', content: 'Hello from a.' },
      { role: 'user', content: 'Hi b' },
    ])

    const onA = await send(a, 'Again a', 6)
    expect(texts(onA).slice(2, 4)).toEqual(['Hi b', 'Hello from b.'])
    expect(model.bodies[2].messages.slice(3)).toEqual([
      { role: 'user', content: 'Hi b' },
      { role: 'assistant', content: 'Hello from b.' },
      { role: 'user', content: 'Again a' },
    ])
  })

  it('shows a tab streaming from one instance the reply another instance ran, without connecting again', async () => {
    const store = await setup()
    const model = fakeModel([says('Answered on a.')])
    const [a, b] = [instance(store, model.fetch), instance(store, model.fetch)]
    const tab = await watch(b)
    expect((await a.request('/api/assistant/messages', json({ text: 'Hi' }, as(1, 'admin')))).status).toBe(202)
    await tab.until((state) => texts(state).at(-1) === 'Answered on a.')
    tab.stop()
    expect(texts(tab.state())).toEqual(['Hi', 'Answered on a.'])
  })

  it('runs a write asked for on one instance once the user approves it on the other, and takes one answer only', async () => {
    const store = await setup()
    const model = fakeModel([proposes(`insert into tasks (title) values ('Ship') returning title`), says('Added.')])
    const [a, b] = [instance(store, model.fetch), instance(store, model.fetch)]

    const asked = await send(a, 'Add a task Ship', 2)
    const card = cardOf(asked)!
    expect(card).toMatchObject({ type: 'card', title: 'Run this change?' })

    const stream = await watch(b)
    expect(cardOf(stream.state())).toMatchObject({ id: card.id, actions: [{ id: 'approve' }, { id: 'reject' }] })
    expect((await b.request('/api/assistant/actions', json({ partId: card.id, actionId: 'approve' }, as(1, 'admin')))).status).toBe(202)
    await stream.until((state) => cardOf(state)?.note !== undefined && texts(state).at(-1)!.endsWith('Added.') && !state.replying)
    stream.stop()

    expect(cardOf(stream.state())).toMatchObject({ note: 'Approved.' })
    expect((await sql<{ title: string }>`select title from tasks`.execute(store.db)).rows).toEqual([{ title: 'Ship' }])
    expect(model.bodies[1].messages.at(-1)).toEqual({ role: 'tool', tool_call_id: 'call-write', content: '{"columns":["title"],"rows":[["Ship"]],"truncated":false}' })
    expect((await a.request('/api/assistant/actions', json({ partId: card.id, actionId: 'approve' }, as(1, 'admin')))).status).toBe(404)
    expect((await sql`select count(*)::int as n from tasks`.execute(store.db)).rows).toEqual([{ n: 1 }])
  })

  it('gives one of two answers sent to both instances at once the card', async () => {
    const store = await setup()
    const model = fakeModel([proposes(`insert into tasks (title) values ('Once') returning title`), says('Added.')])
    const [a, b] = [instance(store, model.fetch), instance(store, model.fetch)]
    const card = cardOf(await send(a, 'Add a task Once', 2))!

    const statuses = await Promise.all([a, b].map(async (app) => (await app.request('/api/assistant/actions', json({ partId: card.id, actionId: 'approve' }, as(1, 'admin')))).status))
    expect(statuses.filter((status) => status === 202)).toHaveLength(1)
    await vi.waitFor(async () => expect((await sql`select title from tasks`.execute(store.db)).rows).toEqual([{ title: 'Once' }]))
  })
})
