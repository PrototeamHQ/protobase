import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { dialog, type LayoutChild, type LayoutNode, type LayoutValue } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { defineFunction } from '../src/functions/define-function'
import { allResources } from '../../../test-support/server'
import { mcpStores, serveMcp, type McpStores } from './support/mcp-app'

// Real scrypt hashing runs on this thread, CPU work a busy machine stretches past 5 s.
vi.setConfig({ testTimeout: 30_000 })

const tickets = resource('tickets')
  .table('tickets')
  .fields({ id: f.integer().readOnly(), title: f.text(), status: f.enum(['open', 'closed']) })
  .primaryKey((r) => r.id)
  .access({ read: () => true, update: () => true, create: () => false, delete: () => false })

// Close sets the status; Rename asks for the new title in a dialog and has a function of sales' write it.
const ticketsView = view<typeof tickets>('tickets').actions((a) => [
  a.update('close', { label: 'Close', when: "status = 'open'", set: { status: 'closed' } }),
  a.flow('rename', { label: 'Rename', steps: [{ dialog: 'rename_ticket' }, { call: 'rename-ticket', body: { id: '{{id}}', title: '{{@form.title}}' } }] }),
])

const node = (type: string, props: Record<string, LayoutValue>, ...children: LayoutChild[]): LayoutNode => ({ type, props, children })
const renameTicket = dialog('rename_ticket', node('Dialog', { title: 'Rename {{title}}' }, node('Input', { name: 'title', label: 'New title', required: true })))

const taken = () =>
  new Response(JSON.stringify({ type: 'urn:protobase:problem:title-taken', title: 'Unprocessable Content', status: 422, detail: 'The title is taken', errors: [{ field: 'title', code: 'title-taken', message: 'Another ticket has this title' }] }), { status: 422, headers: { 'content-type': 'application/problem+json' } })

const renameTicketFunction = defineFunction({ roles: ['sales'] }, async (request, { records }) => {
  const { id, title } = (await request.json()) as { id: number; title: string }
  if (title === 'Taken') return taken()
  const written = await records.update('tickets', id, { title })
  return Response.json({ title: written.record.title })
})

let stores: McpStores
beforeAll(async () => {
  stores = await mcpStores()
  await stores.fixture.pg.exec(`create table tickets (id integer generated always as identity primary key, title text not null, status text not null);
    insert into tickets (title, status) values ('Printer on fire', 'open'), ('Old laptop', 'open');`)
})
afterAll(async () => { await stores.fixture.db.destroy() })

const host = 'localhost:5173'

type Served = Awaited<ReturnType<typeof serveMcp>>

// The JSON-RPC answer, sent as JSON or as one server-sent event.
const resultOf = async (response: Response) => {
  const text = await response.text()
  const data = text.trimStart().startsWith('{') ? text : text.split('\n').find((line) => line.startsWith('data: '))!.slice('data: '.length)
  return (JSON.parse(data) as { result: { content: Array<{ text: string }> } }).result
}

const call = async (app: Served, token: string, name: string, args: object) => {
  const response = await app.request('/api/mcp', {
    body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    headers: { host, accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25', authorization: `Bearer ${token}` },
  })
  return JSON.parse((await resultOf(response)).content[0]!.text) as Record<string, unknown>
}

// Ana's token carries her first role, sales, whose writes over MCP need no approval here.
const served = async (email: string) => {
  const app = await serveMcp(stores, { admin: { mcp: { writes: { resources: ['tickets'], rolesWithoutApproval: ['sales'] } } }, resources: [...allResources, tickets], views: [ticketsView], dialogs: [renameTicket], functions: { 'rename-ticket': renameTicketFunction } })
  const { tokens } = await app.grant(email)
  return { app, mcp: tokens.access_token }
}

describe('actions over MCP', () => {
  it("lists a record's actions, describes a flow by its dialog, runs it through its function as the person, and runs an update", async () => {
    const { app, mcp } = await served('ana@example.com')
    expect((await call(app, mcp, 'get_record', { resource: 'tickets', key: 1 })).actions).toEqual([{ name: 'close', label: 'Close', kind: 'update' }, { name: 'rename', label: 'Rename', kind: 'flow' }])
    expect(await call(app, mcp, 'get_action', { resource: 'tickets', key: 1, action: 'rename' })).toMatchObject({
      description: 'Rename Printer on fire',
      input_schema: { properties: { title: { type: 'string', title: 'New title' } }, required: ['title'] },
    })

    expect(await call(app, mcp, 'run_action', { resource: 'tickets', key: 1, action: 'rename', inputs: { title: 'Printer fixed' } })).toEqual({ ran: [{ call: 'rename-ticket', answer: { title: 'Printer fixed' } }] })
    expect(await call(app, mcp, 'run_action', { resource: 'tickets', key: 1, action: 'rename', inputs: { title: 'Taken' } })).toEqual({ error: 'title-taken', message: 'The title is taken', errors: [{ input: 'title', label: 'New title', message: 'Another ticket has this title' }], ran: [] })
    expect((await call(app, mcp, 'get_record', { resource: 'tickets', key: 1, fields: ['title'] })).record).toEqual({ title: 'Printer fixed' })

    // An update runs, and is refused once its condition no longer holds
    expect(await call(app, mcp, 'run_action', { resource: 'tickets', key: 2, action: 'close' })).toMatchObject({ ran: 'close' })
    expect(await call(app, mcp, 'run_action', { resource: 'tickets', key: 2, action: 'close' })).toEqual({ error: 'does-not-apply', message: 'Close does not apply to this record; nothing ran.', errors: [] })
  })

  it("offers no flow whose function the person may not call", async () => {
    const { app, mcp } = await served('root@example.com')
    expect((await call(app, mcp, 'get_record', { resource: 'tickets', key: 1 })).actions).toEqual([{ name: 'close', label: 'Close', kind: 'update' }])
    expect(await call(app, mcp, 'run_action', { resource: 'tickets', key: 1, action: 'rename', inputs: { title: 'Mine' } })).toEqual({ error: 'not-found', message: 'No action rename you may run on tickets; describe_resource lists them.' })
  })
})
