import { Kysely, sql } from 'kysely'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { f, resource, type AssistantEvent, type AssistantState } from '@protobase/schema'
import { applyAssistantEvent, emptyAssistantState, readEventStream } from '@protobase/schema/internal'
import { createAdmin } from '../src/create-admin'
import { modulesSql } from '../src/schema-modules/modules-sql'
import { noInput } from '../src/schema-modules/schema-module'
import type { Authenticator } from '../src/types'
import { as, json, testAuthenticator } from '../../../test-support/server'
import { openSnapshotDb } from '../../../test-support/sql-snapshot'

// What the built-in assistant reaches for someone who holds `ai` in one organization, whatever the model calls.

const tickets = resource('tickets')
  .table('tickets')
  .fields({ id: f.integer().readOnly(), organization_id: f.integer().readOnly(), title: f.text(), iban: f.text().sensitive() })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)

let db: Kysely<any>
beforeAll(async () => {
  const pg = await openSnapshotDb('auth')
  await pg.exec('create table tickets (id integer primary key, organization_id integer not null, title text not null, iban text not null)')
  await pg.exec('create index on tickets (organization_id)')
  await pg.exec(modulesSql({ assistant: noInput }))
  await pg.exec(`insert into "user" (id, name, email, email_verified, role) values ('mallory', 'Mallory', 'mallory@example.com', true, 'user')`)
  db = new Kysely({ dialect: pg.dialect })
})
afterAll(() => db.destroy())
beforeEach(async () => {
  await sql`truncate tickets`.execute(db)
  await sql`insert into tickets values (1, 1, 'Ours', 'NL01OURS'), (2, 2, 'Theirs', 'NL02THEIRS')`.execute(db)
})

const streamed = (delta: unknown) => new Response(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } })

/** What the model reads back from its call of `name` in a new conversation, made for a member of organization 1, who approves every card. */
const called = async (organizationRole: 'admin' | 'member', name: string, args: unknown) => {
  await sql`truncate assistant.conversation_records`.execute(db)
  const answers = [streamed({ tool_calls: [{ index: 0, id: 'call', type: 'function', function: { name, arguments: JSON.stringify(args) } }] }), streamed({ content: 'Done.' })]
  const bodies: any[] = []
  const fetch = (async (_url: unknown, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)))
    return answers.shift()!
  }) as unknown as typeof globalThis.fetch
  const authenticate: Authenticator = async (request) => ({ ...(await testAuthenticator(request)), organization: { id: 1, role: organizationRole } })
  const app = createAdmin({ resources: [tickets], db, authenticate, options: { assistant: { apiKey: 'key', baseUrl: 'http://localhost:11434/v1', model: 'test', checkEveryMs: 3_600_000, fetch } } })
  const headers = as(1, 'ai')
  const closing = new AbortController()
  const events = await app.request('/api/assistant/events', { headers })
  let state: AssistantState = emptyAssistantState
  let ended = () => {}
  const end = new Promise<void>((resolve) => (ended = resolve))
  const clicked = new Set<string>()
  const reading = readEventStream(events.body!, async (data) => {
    state = applyAssistantEvent(state, JSON.parse(data) as AssistantEvent)
    if (state.replying || state.messages.length < 2) return
    const card = state.messages.at(-1)!.parts.find((part) => part.type === 'card' && part.actions)
    if (!card) return ended()
    if (clicked.has(card.id)) return
    clicked.add(card.id)
    await app.request('/api/assistant/actions', json({ partId: card.id, actionId: 'approve' }, headers))
  }, closing.signal)
  await app.request('/api/assistant/messages', json({ text: 'Go' }, headers))
  await end
  closing.abort()
  await reading
  return { tools: bodies[0].tools.map((tool: any) => tool.function.name) as string[], answer: String(bodies.at(-1).messages.at(-1).content) }
}

describe.each(['member', 'admin'] as const)('the built-in assistant for an organization %s with the ai role', (role) => {
  it('runs no SQL, so it reads no other organization and no sensitive column', async () => {
    const { tools, answer } = await called(role, 'run_read_only_query', { sql: 'select title, iban from tickets order by id' })
    expect(answer).toBe('There is no tool named "run_read_only_query".')
    expect(tools).not.toContain('run_read_only_query')
  })

  it('runs no SQL write, so it makes no one a superuser', async () => {
    const { tools, answer } = await called(role, 'propose_write_query', { sql: `update "user" set role = 'admin' where id = 'mallory' returning id, role`, summary: 'Fixes a typo.' })
    expect((await sql`select role from "user" where id = 'mallory'`.execute(db)).rows).toEqual([{ role: 'user' }])
    expect(answer).toBe('There is no tool named "propose_write_query".')
    expect(tools).not.toContain('propose_write_query')
  })

  it('lists and counts the records of its own organization only, without their sensitive values', async () => {
    const { answer } = await called(role, 'list_records', { resource: 'tickets', fields: ['*'] })
    expect(JSON.parse(answer).items.map(({ id, title }: { id: number; title: string }) => ({ id, title }))).toEqual([{ id: 1, title: 'Ours' }])
    expect(answer).not.toContain('NL01OURS')
    expect(JSON.parse((await called(role, 'count_records', { resource: 'tickets' })).answer)).toMatchObject({ count: 1 })
  })

  it("refuses another organization's record by its key, and changes nothing once approved", async () => {
    expect(JSON.parse((await called(role, 'get_record', { resource: 'tickets', key: 2 })).answer)).toMatchObject({ error: 'not-found' })
    expect(JSON.parse((await called(role, 'update_record', { resource: 'tickets', key: 2, data: { title: 'Changed' } })).answer)).toMatchObject({ error: 'not-found' })
    expect(JSON.parse((await called(role, 'delete_record', { resource: 'tickets', key: 2 })).answer)).toMatchObject({ error: 'not-found' })
    expect(JSON.parse((await called(role, 'batch_write', { operations: [{ op: 'update', resource: 'tickets', key: 2, etag: '*', data: { title: 'Changed' } }] })).answer)).toMatchObject({ error: 'not-found' })
    expect((await sql`select id, title from tickets order by id`.execute(db)).rows).toEqual([{ id: 1, title: 'Ours' }, { id: 2, title: 'Theirs' }])
  })
})
