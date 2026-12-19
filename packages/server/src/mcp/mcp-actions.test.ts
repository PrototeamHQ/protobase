import { describe, expect, it, vi } from 'vitest'
import type { Deps } from '../deps'
import type { Session } from '../types'
import { mcpActions } from './mcp-actions'

const generateField = vi.hoisted(() => vi.fn(async () => ({ record: { id: 7 }, etag: '"v2"' })))
vi.mock('../ai/generate-route', () => ({ generateField }))
const runCreateAction = vi.hoisted(() => vi.fn(async () => ({ entry: { name: 'credit_notes' }, record: { id: 9 }, etag: '"c1"' })))
vi.mock('../create-action', () => ({ runCreateAction }))
vi.mock('../assistant/records', () => ({ toolKey: () => ({ entry: { name: 'invoices' }, key: [7] }) }))

const session: Session = { user: { id: 'ann', roles: ['sales'] } }
const calls = vi.fn(async () => Response.json({ number: 'F-7' }))
const actions = mcpActions({ deps: {} as Deps, meta: { forCaller: vi.fn() }, calls, session, preferred: [], request: new Request('https://app.example/api/mcp', { headers: { 'user-agent': 'client/1', authorization: 'Bearer secret' } }) })

describe('mcpActions', () => {
  it("runs an AI action with the ETag the record was read with, so one changed since is refused", async () => {
    await actions.generate('invoices', 7, 'summarize', '"v1"')
    expect(generateField).toHaveBeenCalledWith({}, { name: 'invoices' }, session, [7], { action: 'summarize' }, expect.any(AbortSignal), '"v1"')
  })

  it('runs a create action with its answers, naming the resource it created in', async () => {
    expect(await actions.create('invoices', 7, 'credit', { reason: 'Damaged' })).toEqual({ resource: 'credit_notes', record: { id: 9 }, etag: '"c1"' })
    expect(runCreateAction).toHaveBeenCalledWith({}, { name: 'invoices' }, session, [7], { action: 'credit', inputs: { reason: 'Damaged' } })
  })

  it("calls a function with the app's origin and the client's agent, never its token", async () => {
    expect(await actions.call('send-preview', { method: 'GET', query: { id: '7' } })).toEqual({ ok: true, value: { number: 'F-7' } })
    const [name, request, as] = calls.mock.calls[0] as unknown as [string, Request, Session]
    expect([name, request.url, request.headers.get('user-agent'), request.headers.get('authorization'), as]).toEqual(['send-preview', 'https://app.example/?id=7', 'client/1', null, session])
  })
})
