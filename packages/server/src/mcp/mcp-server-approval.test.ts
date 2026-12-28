import { createMcpHandler } from '@modelcontextprotocol/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { batchWriteTool } from '../assistant/batch-write-tool'
import type { ToolRecords } from '../assistant/records'
import { defineTool, type McpTool, type ToolForm } from '../assistant/tools'
import { writeRecordTools } from '../assistant/write-record-tools'
import { requestLocale } from '../locale/request-locale'
import { forbidden } from '../problem'
import type { Session } from '../types'
import { approvalLifetime, type McpApprovals } from './mcp-approval-store'
import { testApprovals } from './testing/test-approvals'
import { mcpServer } from './mcp-server'

const resource = new URL('http://localhost/api/mcp')
const ann: Session = { user: { id: 1, roles: ['sales'] }, client: { id: 'client', scopes: ['mcp'] } }

const records = {
  get: vi.fn(async () => ({ record: { id: 1, title: 'old' }, etag: '"v1"' })),
  create: vi.fn(async () => ({ record: { id: 1 }, etag: '"v1"' })),
  update: vi.fn(async () => ({ record: { id: 1 }, etag: '"v2"' })),
  delete: vi.fn(async () => undefined),
  batch: vi.fn(async () => []),
  softDeleteField: vi.fn(async () => undefined),
}
const writes = () => records.create.mock.calls.length + records.update.mock.calls.length + records.delete.mock.calls.length + records.batch.mock.calls.length
const report = vi.fn()

type Caller = { session?: Session; resource?: URL; approvals?: McpApprovals; tools?: McpTool[]; acceptLanguage?: string; rolesWithoutApproval?: string[]; capabilities?: object; signal?: AbortSignal }
type Round = { requestState?: unknown; inputResponses?: object }

let approvals: McpApprovals
beforeEach(() => {
  approvals = testApprovals()
  vi.clearAllMocks()
})
afterEach(() => vi.useRealTimers())

// One 2026-07-28 tools/call, as `mcpHandler` serves it: admitted, with the token's resource in its `authInfo`.
const send = async (name: string, args: object, round: Round = {}, caller: Caller = {}) => {
  const context = { session: caller.session ?? ann, records: records as unknown as ToolRecords, resources: async () => ({ models: [], views: [] }), show: () => {} }
  const tools = caller.tools ?? [...writeRecordTools(), batchWriteTool()]
  const handler = createMcpHandler(
    ({ requestInfo }) => mcpServer({ info: { name: 'App', version: '1.0.0' }, tools, context: { ...context, locale: requestLocale(undefined, requestInfo!) }, report, rolesWithoutApproval: caller.rolesWithoutApproval, approvals: caller.approvals ?? approvals }),
    { legacy: 'stateless' },
  )
  const params = {
    name,
    arguments: args,
    ...round,
    _meta: {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientCapabilities': caller.capabilities ?? { elicitation: {} },
      'io.modelcontextprotocol/clientInfo': { name: 'client', version: '1.0.0' },
    },
  }
  const response = await handler.fetch(new Request('http://localhost/api/mcp', {
    method: 'POST',
    signal: caller.signal,
    headers: {
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
      'mcp-protocol-version': '2026-07-28',
      'mcp-method': 'tools/call',
      'mcp-name': name,
      ...(caller.acceptLanguage && { 'accept-language': caller.acceptLanguage }),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params }),
  }), { authInfo: { token: 't', clientId: 'client', scopes: ['mcp'], resource: caller.resource ?? resource } })
  if (response.status === 499) return { status: response.status }
  const text = await response.text()
  return JSON.parse(text.startsWith('{') ? text : text.split('\n').find((line) => line.startsWith('data: '))!.slice(6))
}

const accept = { action: 'accept', content: { approve: true } }

const ask = async (name: string, args: object, caller?: Caller) => {
  const { result } = await send(name, args, {}, caller)
  expect(result).toMatchObject({ resultType: 'input_required' })
  return { state: result.requestState as string, key: Object.keys(result.inputRequests)[0]! }
}

const answer = async (name: string, args: object, asked: { state: unknown; key: string }, caller?: Caller, given: object = accept) =>
  (await send(name, args, { requestState: asked.state, inputResponses: { [asked.key]: given } }, caller)).result

const asksAgain = (result: { resultType?: string }) => expect(result).toMatchObject({ resultType: 'input_required' })

describe("an MCP tool's own form", () => {
  const form: ToolForm = { message: 'Choose a name', requestedSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] }, state: { step: 2 } }
  const received = vi.fn()
  const choose = defineTool({
    name: 'choose', description: 'Ask for a name.', parameters: { type: 'object', properties: { id: { type: 'integer' } } },
    run: async (args, { canAsk, formAnswer }) => {
      received(canAsk, formAnswer)
      args.id = 7
      if (!formAnswer) return form
      return { content: [{ type: 'text', text: formAnswer.action }], structuredContent: { ...formAnswer }, isError: formAnswer.action !== 'accept' }
    },
  })
  const client = { id: 'one', scopes: ['mcp'], consentId: 'connection' }
  const session = { ...ann, client }
  const caller = { tools: [choose, { ...choose, name: 'other' }], session }
  const args = { id: 1 }
  const given = { action: 'accept', content: { name: 'Ann' } }
  const start = () => ask('choose', args, caller)

  it.each([given, { action: 'decline' }, { action: 'cancel' }])('returns the state and %j once, and passes through the native result', async (reply) => {
    const asked = await start()
    expect(received).toHaveBeenCalledWith(true, undefined)
    const result = await answer('choose', args, asked, caller, reply)
    expect(result).toEqual({
      resultType: 'complete', _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'App', version: '1.0.0' } },
      content: [{ type: 'text', text: reply.action }], structuredContent: { state: form.state, ...reply }, isError: reply.action !== 'accept',
    })
    expect((await answer('choose', args, asked, caller, reply)).isError).toBe(true)
    expect(received).toHaveBeenCalledTimes(2)
  })

  it('refuses changed state, another caller, connection, tool, arguments or answer key before running', async () => {
    const asked = await start()
    const state = asked.state.slice(0, -1) + (asked.state.endsWith('0') ? '1' : '0')
    expect((await answer('choose', args, { ...asked, state }, caller)).isError).toBe(true)
    expect((await answer('choose', args, { ...asked, state: asked.state.slice(1) }, caller)).isError).toBe(true)
    for (const other of [
      { session: { ...session, user: { ...ann.user, id: 2 } } },
      { session: { ...session, tenant: 8 } },
      { session: { ...session, organization: { id: 8 } } },
      { session: { ...session, client: { ...client, id: 'two' } } },
      { session: { ...session, client: { ...client, consentId: 'other' } } },
      { session: { ...session, client: { ...client, deviceSession: 'another' } } },
      { session: { ...session, client: { ...client, hostTokenHash: 'another' } } },
      { resource: new URL('https://other.example/api/mcp') },
    ]) expect((await answer('choose', args, asked, { ...caller, ...other })).isError).toBe(true)
    expect(received).toHaveBeenCalledTimes(1)
    expect((await answer('choose', args, asked, caller, given)).structuredContent).toEqual({ state: form.state, ...given })
    expect((await answer('other', args, await start(), caller)).isError).toBe(true)
    expect((await answer('choose', { id: 7 }, await start(), caller)).isError).toBe(true)
    expect((await answer('choose', args, { ...await start(), key: asked.key }, caller)).isError).toBe(true)
    expect(received).toHaveBeenCalledTimes(5)
  })

  it('refuses oversized or deeply nested answers before the tool runs again', async () => {
    let nested: object = { name: 'Ann' }
    for (let i = 0; i < 32; i++) nested = { x: nested }
    for (const content of [{ name: 'é'.repeat(8192) }, nested]) {
      const result = await answer('choose', args, await start(), caller, { action: 'accept', content })
      expect(result).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('invalid-form') }] })
    }
    expect(received).toHaveBeenCalledTimes(2)
    expect(report).not.toHaveBeenCalled()
  })

  it('reports a client without forms and sends it no request', async () => {
    const mint = vi.spyOn(approvals.forms!, 'ask')
    for (const capabilities of [{}, { elicitation: { url: {} } }]) {
      const { result } = await send('choose', args, {}, { ...caller, capabilities })
      expect(received).toHaveBeenLastCalledWith(false, undefined)
      expect(result).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('forms-unsupported') }] })
      expect(result).not.toHaveProperty('inputRequests')
    }
    expect(mint).not.toHaveBeenCalled()
  })

  it('keeps form input through a separate approval, and only skips that approval for exempt roles', async () => {
    const saved = vi.fn()
    const save = defineTool({
      ...choose, name: 'save',
      run: async (_, { formAnswer, approve }) => {
        if (!formAnswer) return form
        // A tool editing its copy on the first run cannot change the reply carried through approval.
        const reply = structuredClone(formAnswer)
        if (formAnswer.content) formAnswer.content.name = 'Edited'
        if (await approve({ title: 'Save?' }) !== 'approved') return 'declined'
        saved(reply)
        return 'saved'
      },
    })
    const user = { tools: [save] }
    const asked = await ask('save', args, user)
    const reply = { action: 'accept', content: { name: 'Ann', approve: true } }
    const forged = asked.key.replace('form-', 'approve-')
    const approval = (await send('save', args, { requestState: asked.state, inputResponses: { [asked.key]: reply, [forged]: accept } }, user)).result
    asksAgain(approval)
    const key = Object.keys(approval.inputRequests)[0]!
    expect(key).toMatch(/^approve-/)
    expect(saved).not.toHaveBeenCalled()
    expect(await answer('save', args, { state: approval.requestState, key }, user)).toMatchObject({ content: [{ text: 'saved' }] })
    expect(saved).toHaveBeenCalledWith({ state: form.state, ...reply })
    const exempt = { ...user, rolesWithoutApproval: ['sales'] }
    expect(await answer('save', args, await ask('save', args, exempt), exempt, given)).toMatchObject({ content: [{ text: 'saved' }] })
    expect(saved).toHaveBeenCalledTimes(2)
  })

  it('aborts work on disconnect and on normal return', async () => {
    const disconnect = new AbortController()
    const signals: AbortSignal[] = []
    const tool = defineTool({ ...choose, run: async (_, { signal }) => {
      signals.push(signal!)
      if (signals.length === 2) {
        disconnect.abort()
        await new Promise<void>((resolve) => {
          if (signal!.aborted) resolve()
          else signal!.addEventListener('abort', () => resolve(), { once: true })
        })
      }
      return String(signal!.aborted)
    } })
    expect((await send('choose', args, {}, { tools: [tool] })).result.content[0].text).toBe('false')
    expect(signals[0]!.aborted).toBe(true)
    expect(await send('choose', args, {}, { tools: [tool], signal: disconnect.signal })).toEqual({ status: 499 })
    expect(signals[1]!.aborted).toBe(true)
  })
})

const operations = (count: number, last = 'a') => Array.from({ length: count }, (_, index) => ({ op: 'create', resource: 'tasks', data: { n: index, last: index === count - 1 ? last : 'a' } }))

const calls: Record<string, object> = {
  create_record: { resource: 'tasks', data: { title: 'x' } },
  update_record: { resource: 'tasks', key: 1, data: { title: 'x' }, etag: '"v1"' },
  delete_record: { resource: 'tasks', key: 1, etag: '"v1"' },
  batch_write: { operations: operations(2) },
}

describe.each(Object.entries(calls))('%s over MCP', (name, args) => {
  it('writes once with the approval it asked for, and asks again when the retry is replayed', async () => {
    const asked = await ask(name, args)
    expect(await answer(name, args, asked)).toMatchObject({ resultType: 'complete' })
    asksAgain(await answer(name, args, asked))
    expect(writes()).toBe(1)
  })

  it('writes once when two copies of one approved retry arrive at once', async () => {
    const asked = await ask(name, args)
    const results = await Promise.all([answer(name, args, asked), answer(name, args, asked)])
    expect(results.filter((result) => result.resultType === 'input_required')).toHaveLength(1)
    expect(writes()).toBe(1)
  })

  it('asks again for an answer without a state, an expired one, or one from another user', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 9, 25, 12) })
    const asked = await ask(name, args)
    asksAgain((await send(name, args, { inputResponses: { [asked.key]: accept } })).result)
    asksAgain(await answer(name, args, asked, { session: { ...ann, user: { id: 2, roles: ['sales'] } } }))
    vi.setSystemTime(Date.UTC(2026, 9, 25, 12) + approvalLifetime)
    asksAgain(await answer(name, args, asked))
    expect(writes()).toBe(0)
  })

  it('asks again for the same user in another scope', async () => {
    for (const caller of [
      { session: { ...ann, organization: { id: 7 } } },
      { session: { ...ann, tenant: 7 } },
      { session: { ...ann, client: { id: 'other', scopes: ['mcp'] } } },
      { resource: new URL('http://localhost/other/mcp') },
    ]) {
      const asked = await ask(name, args)
      asksAgain(await answer(name, args, asked, caller))
    }
    expect(writes()).toBe(0)
  })

  it('asks again for an accept filed under the bare key, or another ask\'s', async () => {
    const first = await ask(name, args)
    const second = await ask(name, args)
    asksAgain(await answer(name, args, { state: second.state, key: first.key }))
    const third = await ask(name, args)
    asksAgain(await answer(name, args, { state: third.state, key: 'approve' }))
    expect(writes()).toBe(0)
  })

  it.each([{ action: 'decline' }, { action: 'decline', content: { approve: true } }, { action: 'cancel' }, { action: 'accept', content: { approve: 1 } }, { action: 'accept' }])('writes nothing for %j', async (given) => {
    const asked = await ask(name, args)
    const result = await answer(name, args, asked, undefined, given)
    expect(result).toMatchObject({ resultType: 'complete' })
    expect(result.content[0].text).toMatch(/not approve/)
    expect(writes()).toBe(0)
  })

  it.each([{ state: 1 }, [], 1, ''])('writes nothing for a requestState of %j', async (state) => {
    const asked = await ask(name, args)
    const sent = await send(name, args, { requestState: state, inputResponses: { [asked.key]: accept } })
    if (sent.result) asksAgain(sent.result)
    else expect(sent.error).toMatchObject({ code: -32602, message: 'Invalid or expired requestState' })
    expect(writes()).toBe(0)
  })
})

describe('an MCP approval', () => {
  it('keeps a device approval with the same person, tenant, organization, app and device sign-in', async () => {
    const client = { id: 'device:one', scopes: ['mcp'], device: true as const, deviceSession: 'first' }
    const session: Session = { ...ann, client, tenant: 4, organization: { id: 4 } }
    const args = calls.create_record!
    const asked = await ask('create_record', args, { session })
    for (const caller of [
      { session: { ...session, user: { ...session.user, id: 2 } } },
      { session: { ...session, tenant: 5 } },
      { session: { ...session, organization: { id: 5 } } },
      { session, resource: new URL('https://other.example/api/mcp') },
      { session: { ...session, client: { ...client, id: 'device:two' } } },
      { session: { ...session, client: { ...client, deviceSession: 'second' } } },
      { session: { ...session, client: { id: client.id, scopes: ['mcp'] } } },
    ]) asksAgain(await answer('create_record', args, asked, caller))
    expect(writes()).toBe(0)
    expect(await answer('create_record', args, asked, { session })).toMatchObject({ resultType: 'complete' })
    expect(writes()).toBe(1)
  })

  it('asks in the language the request accepts, saying a delete is for good', async () => {
    const { result } = await send('delete_record', calls.delete_record!, {}, { acceptLanguage: 'nl-BE, en;q=0.5' })
    const { params } = Object.values(result.inputRequests as Record<string, { params: { message: string; requestedSchema: { properties: { approve: { title: string } } } } }>)[0]!
    expect(params.message).toBe('Tasks #1 verwijderen?\n\nDit kan niet ongedaan worden gemaakt: het record wordt definitief verwijderd.')
    expect(params.requestedSchema.properties.approve.title).toBe('Definitief verwijderen')
  })

  it('holds only for the batch it was asked for, even one that differs past what it shows', async () => {
    const batchA = { operations: operations(60, 'a') }
    const batchB = { operations: operations(60, 'b') }
    asksAgain(await answer('batch_write', batchB, await ask('batch_write', batchA)))
    expect(records.batch).not.toHaveBeenCalled()
  })

  it('holds for neither a reordered batch, nor added fields, nor an own __proto__ key', async () => {
    const batch = { operations: operations(2) }
    const reordered = { operations: [...operations(2)].reverse() }
    const nulled = { operations: operations(2).map((operation) => ({ ...operation, data: { ...operation.data, b: null } })) }
    const proto = JSON.parse(JSON.stringify(batch).replace('"data":{', '"data":{"__proto__":{"n":5},'))
    for (const other of [reordered, nulled, proto]) {
      const result = await answer('batch_write', other, await ask('batch_write', batch))
      if (result.resultType !== 'input_required') expect(result.content[0].text).toMatch(/nothing was written/)
    }
    expect(records.batch).not.toHaveBeenCalled()
  })

  it('holds for neither another record, another resource, nor another tool', async () => {
    const update = calls.update_record!
    asksAgain(await answer('update_record', { ...update, key: 2 }, await ask('update_record', update)))
    asksAgain(await answer('create_record', { resource: 'notes', data: { title: 'x' } }, await ask('create_record', calls.create_record!)))
    asksAgain(await answer('create_record', update, await ask('update_record', update)))
    const remove = calls.delete_record!
    asksAgain(await answer('delete_record', { ...remove, key: 2 }, await ask('delete_record', remove)))
    asksAgain(await answer('update_record', update, await ask('delete_record', remove)))
    asksAgain(await answer('delete_record', remove, await ask('update_record', update)))
    expect(writes()).toBe(0)
  })

  it('authorizes nothing: the access rules still refuse an approved write', async () => {
    records.create.mockRejectedValueOnce(forbidden('access-denied', 'You may not create tasks'))
    const args = calls.create_record!
    const result = await answer('create_record', args, await ask('create_record', args))
    expect(JSON.parse(result.content[0].text)).toEqual({ error: 'access-denied', message: 'You may not create tasks' })
  })

  it('binds the call as sent, whatever the tool changes in its arguments', async () => {
    const stamped = defineTool({
      name: 'stamped',
      description: 'Stamps its arguments, then asks.',
      parameters: { type: 'object', properties: { title: { type: 'string' } } },
      run: async (args, context) => {
        args.stamp = Math.random()
        return (await context.approve({ title: 'Write it?' })) === 'approved' ? 'written' : 'not approved'
      },
    })
    const caller = { tools: [stamped] }
    expect(await answer('stamped', { title: 'x' }, await ask('stamped', { title: 'x' }, caller), caller)).toMatchObject({ content: [{ text: 'written' }] })
    asksAgain(await answer('stamped', { title: 'y' }, await ask('stamped', { title: 'x' }, caller), caller))
  })

  it('ends in a failure without detail when it cannot be asked or bound, and writes nothing', async () => {
    const failed = { content: [{ type: 'text', text: 'The server failed to answer.' }], isError: true }
    const broken = { ask: () => Promise.reject(new Error('mint secret')), check: approvals.check }
    expect((await send('create_record', calls.create_record!, {}, { approvals: broken })).result).toMatchObject(failed)
    const deep = JSON.parse(`${'{"a":'.repeat(40)}1${'}'.repeat(40)}`)
    expect((await send('create_record', { resource: 'tasks', data: deep })).result).toMatchObject(failed)
    expect(report).toHaveBeenCalledTimes(2)
    expect(writes()).toBe(0)
  })
})
