import { Kysely } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { f, resource, view, type AccessContext } from '@protobase/schema'
import { createAdmin } from '../src/create-admin'
import { signTestToken, testAuthenticator } from '../../../test-support/server'
import { openSnapshotDb } from '../../../test-support/sql-snapshot'

// A case people and a bot talk about: the bot looks a caller up with a tool and posts a card an agent confirms.
const isIn = (ctx: AccessContext, role: string) => (ctx.user?.roles ?? []).includes(role)
const everyoneReads = { read: () => true, list: () => true }
const byTheBot = { ...everyoneReads, create: (ctx: AccessContext) => isIn(ctx, 'bot') }

const cases = resource('cases').table('cases').fields({ id: f.integer().readOnly(), title: f.text() }).primaryKey((r) => r.id).access(everyoneReads)

const messages = resource('messages')
  .table('messages')
  .fields({
    id: f.integer().readOnly().filterable().sortable(),
    case_id: f.relation('cases').filterable(),
    author_id: f.text().readOnly(),
    body: f.text(),
    mentions: f.json().optional(),
    sent_at: f.timestamp().readOnly().sortable(),
  })
  .primaryKey((r) => r.id)
  .author((r) => r.author_id)
  .access({ ...everyoneReads, create: () => true })

const toolCalls = resource('tool_calls')
  .table('tool_calls')
  .fields({
    id: f.integer().readOnly(),
    case_id: f.relation('cases').filterable(),
    tool: f.text(),
    called_at: f.timestamp().readOnly().sortable(),
    state: f.enum(['running', 'done', 'error']),
    input: f.json().optional(),
    output: f.json().optional(),
  })
  .primaryKey((r) => r.id)
  .access({ ...byTheBot, read: (ctx) => !isIn(ctx, 'guest'), list: (ctx) => !isIn(ctx, 'guest'), update: (ctx) => isIn(ctx, 'bot') })

const suggestions = resource('suggestions')
  .table('suggestions')
  .fields({ id: f.integer().readOnly(), message_id: f.relation('messages').filterable(), title: f.text(), state: f.enum(['open', 'confirmed', 'dismissed']) })
  .primaryKey((r) => r.id)
  .access({ ...byTheBot, update: (ctx) => isIn(ctx, 'agent') })

const conversation = {
  resource: 'messages',
  field: 'case_id',
  sender: 'author_id',
  time: 'sent_at',
  text: 'body',
  mentions: 'mentions',
  calls: { resource: 'tool_calls', field: 'case_id', name: 'tool', time: 'called_at', status: 'state', input: 'input', result: 'output' },
  cards: { resource: 'suggestions', field: 'message_id', fields: ['state'], actions: ['confirm', 'dismiss'] },
}
const casesView = view<typeof cases>('cases').record({ conversation })
const suggestionsView = view<typeof suggestions>('suggestions').actions((a) => [
  a.update('confirm', { label: 'Yes, confirm', when: "state = 'open'", set: { state: 'confirmed' } }),
  a.update('dismiss', { label: 'No', when: "state = 'open'", set: { state: 'dismissed' } }),
])

let db: Kysely<any>
let app: ReturnType<typeof createAdmin>
beforeAll(async () => {
  const pg = await openSnapshotDb('empty')
  await pg.exec(`create table cases (id integer primary key, title text not null);
    create table messages (id integer generated always as identity primary key, case_id integer not null references cases, author_id text not null, body text not null, mentions jsonb, sent_at timestamptz not null default now());
    create table tool_calls (id integer generated always as identity primary key, case_id integer not null references cases, tool text not null, called_at timestamptz not null default now(), state text not null, input jsonb, output jsonb);
    create table suggestions (id integer generated always as identity primary key, message_id integer not null references messages on delete cascade, title text not null, state text not null);
    create index on tool_calls (case_id, called_at);
    create index on suggestions (message_id);
    insert into cases values (1, 'Incoming call')`)
  db = new Kysely({ dialect: pg.dialect })
  app = createAdmin({ resources: [cases, messages, toolCalls, suggestions], views: [casesView, suggestionsView], db, authenticate: testAuthenticator })
})
afterAll(async () => { await db.destroy() })

const as = (sub: string, role: string) => async (method: string, path: string, body?: unknown) => {
  const headers = { authorization: `Bearer ${signTestToken({ sub, roles: [role] })}`, 'content-type': 'application/json', 'if-match': '*' }
  const response = await app.request(`/api${path}`, { method, headers, ...(body !== undefined && { body: JSON.stringify(body) }) })
  return { status: response.status, body: await response.json() }
}
const ann = as('ann', 'agent')
const bot = as('bot', 'bot')
const guest = as('gus', 'guest')
const list = async (resourceName: string, filter: string) => (await ann('GET', `/v1/${resourceName}?filter=${encodeURIComponent(filter)}`)).body.items
const pageOf = async (person: typeof ann) => (await person('GET', '/meta')).body.views.find((entry: { resource: string }) => entry.resource === 'cases').record.conversation

describe('a conversation with a chatbot', () => {
  it('serves mentions, tool calls and cards of one conversation page together, without the calls for who may not read them', async () => {
    expect(await pageOf(ann)).toEqual(conversation)
    const { calls: _, ...withoutCalls } = conversation
    expect(await pageOf(guest)).toEqual(withoutCalls)
  })

  it('goes from a mention to a confirmed card: the bot replies, calls a tool and posts a card, and a person presses its button', async () => {
    const asked = await ann('POST', '/v1/messages', { case_id: 1, body: '@Bo who is calling?', mentions: ['bo'] })
    expect(asked).toMatchObject({ status: 201, body: { author_id: 'ann', mentions: ['bo'] } })

    const called = await bot('POST', '/v1/tool_calls', { case_id: 1, tool: 'find_customer', state: 'running', input: { phone: '+31 20 123 4567' } })
    expect(called.status).toBe(201)
    await bot('PATCH', `/v1/tool_calls/${called.body.id}`, { state: 'done', output: { name: 'John', company: 'Company X' } })
    expect(await list('tool_calls', 'case_id = 1')).toMatchObject([{ tool: 'find_customer', state: 'done', input: { phone: '+31 20 123 4567' }, output: { name: 'John', company: 'Company X' } }])

    const replied = await bot('POST', '/v1:batchWrite', {
      ops: [
        { op: 'create', resource: 'messages', data: { case_id: 1, body: 'I found the caller.' }, ref: 'reply' },
        { op: 'create', resource: 'suggestions', data: { message_id: { $ref: 'reply' }, title: 'This is John from Company X', state: 'open' } },
      ],
    })
    expect(replied.status).toBe(200)
    const [reply, card] = replied.body.results.map((result: { record: { id: number } }) => result.record)
    expect(reply).toMatchObject({ author_id: 'bot' })

    // The button acts with the access of who presses it: the bot may post a card, not confirm it
    expect((await bot('POST', `/v1/suggestions/${card.id}:update`, { action: 'confirm' })).status).toBe(403)
    expect((await ann('POST', `/v1/suggestions/${card.id}:update`, { action: 'confirm' })).status).toBe(200)
    expect(await list('suggestions', `in(message_id, ${reply.id})`)).toMatchObject([{ title: 'This is John from Company X', state: 'confirmed' }])
    // Settled, the card takes no second answer
    expect((await ann('POST', `/v1/suggestions/${card.id}:update`, { action: 'dismiss' })).status).toBe(409)
  })
})
