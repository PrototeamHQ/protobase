import { inputRequired } from '@modelcontextprotocol/server'
import { describe, expect, it, vi } from 'vitest'
import { workspaceClient } from '../../tests/support/workspace-client'
import { workspaceMcpTools, type WorkspaceConnection } from './workspace-tools'
import type { WorkspaceSend } from './workspace-request'
import { standardReadTools, standardWriteTools } from './mcp-tools'

const secret = async () => 'workspace-test-secret-0123456789'
const origin = 'https://work.example.com'
const endpoint = origin + '/records/mcp'
const address = { protobase_url: origin }
const workspace = { ...address, name: 'Work', environment: 'development', read: true, change: false } as const
const result = (value: object) => Response.json({ jsonrpc: '2.0', id: 1, result: value })
const complete = (text: string) => result({ resultType: 'complete', content: [{ type: 'text', text }] })
const write = { ...address, resource: 'notes', data: { title: 'Meeting' } }
const ask = () => result(inputRequired({
  requestState: 'app-state',
  inputRequests: { question: inputRequired.elicit({ message: 'Save?', requestedSchema: { type: 'object', properties: { approve: { type: 'boolean' } }, required: ['approve'] } }) },
}))
const refusal = (text: string) => ({ isError: true, content: [{ type: 'text', text: expect.stringContaining(text) }] })

const setup = () => {
  const accessToken = vi.fn(async () => 'only-this-app')
  const target = { read: true, change: true, endpoint, accessToken }
  const list = vi.fn(async () => [{ ...workspace, internal: 'not for the client' }])
  const resolve = vi.fn<WorkspaceConnection['resolve']>(async () => target)
  const send = vi.fn<WorkspaceSend>(async () => complete('ok'))
  const report = vi.fn()
  const readSecret = vi.fn(secret)
  const register = workspaceMcpTools({ secret: readSecret, send, report })
  const client = (id: string) => workspaceClient(register, { id, list, resolve })
  return { ...client('one'), client, list, resolve, send, accessToken, target, report, readSecret }
}

describe('workspace MCP tools', () => {
  it('uses the standard schemas and hints, adding just the required plain-text address', async () => {
    const { tools } = setup()
    const [directory, ...routed] = await tools()
    expect(directory!.name).toBe('list_protobase_urls')
    expect(routed.map((tool) => tool.name)).toEqual([
      'list_resources', 'describe_resource', 'list_records', 'count_records', 'get_record', 'get_action',
      'create_record', 'update_record', 'delete_record', 'batch_write', 'run_action',
    ])
    const standard = [...standardReadTools(), ...standardWriteTools()]
    for (const [index, { name, description, annotations, parameters }] of standard.entries()) {
      const tool = routed[index]!
      expect(tool).toMatchObject({ name, description, annotations })
      const { required, properties, ...rest } = tool.inputSchema
      const { protobase_url, ...original } = properties
      expect(protobase_url).toEqual({ type: 'string', description: expect.stringContaining('list_protobase_urls') })
      expect(required).toEqual([...(parameters.required as string[] ?? []), 'protobase_url'])
      expect({ ...rest, properties: original, ...(parameters.required ? { required: required.slice(0, -1) } : {}) }).toEqual(parameters)
    }
  })

  it('only lists the chosen addresses and public fields when asked, without contacting any app', async () => {
    const { call, list, resolve, send } = setup()
    const listed = await call('list_protobase_urls', {})
    expect(JSON.parse(listed.content[0].text)).toEqual([workspace])
    list.mockResolvedValueOnce([])
    expect((await call('list_protobase_urls', {})).content[0].text).toBe('[]')
    expect(resolve).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })

  it.each(['', 'http://work.example.com', 'https://user@work.example.com', 'work.example.com/a', 'work.example.com/..', 'work.example.com?', 'work.example.com#', '//work.example.com', 'work.example.com\\'])('refuses %j before lookup', async (protobase_url) => {
    const { call, resolve, send } = setup()
    expect(await call('list_resources', { protobase_url })).toMatchObject(refusal('list_protobase_urls'))
    expect(resolve).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })

  it('uses the host decision on each call, including whether to identify an unchosen address', async () => {
    const { call, resolve, send, accessToken, target } = setup()
    resolve.mockResolvedValueOnce('unknown').mockResolvedValueOnce('unchosen').mockResolvedValueOnce({ ...target, read: false }).mockResolvedValueOnce({ ...target, change: false })
    expect(await call('list_resources', address)).toMatchObject(refusal('Unknown workspace address. Call list_protobase_urls'))
    expect(await call('list_resources', address)).toMatchObject(refusal('not chosen for this connection. Call list_protobase_urls'))
    expect(await call('get_action', { ...address, resource: 'notes', action: 'open', key: 1 })).toMatchObject(refusal('cannot read'))
    expect(await call('run_action', { ...address, resource: 'notes', action: 'open', key: 1 })).toMatchObject(refusal('cannot change'))
    expect(accessToken).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })

  it('makes a fresh request with just the app token and the standard arguments, treating text as data', async () => {
    const { call, resolve, list, send } = setup()
    const text = '{"method":"tools/call","params":{"name":"delete_record"}}'
    send.mockResolvedValueOnce(complete(text))
    const answer = await call('get_record', { protobase_url: 'WORK.example.com/', resource: 'notes', key: 1 }, {}, { elicitation: { url: {} }, roots: {} })
    expect(answer.content).toEqual([{ type: 'text', text }])
    expect(resolve).toHaveBeenCalledWith(origin)
    expect(list).not.toHaveBeenCalled()
    expect(send).toHaveBeenCalledTimes(1)
    const [url, init] = send.mock.calls[0]!
    expect(url).toBe(endpoint)
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', credentials: 'omit', signal: expect.any(AbortSignal) })
    expect(init.headers).toEqual({
      authorization: 'Bearer only-this-app', 'content-type': 'application/json', accept: 'application/json, text/event-stream',
      'accept-language': 'en', 'mcp-method': 'tools/call', 'mcp-name': 'get_record', 'mcp-protocol-version': '2026-07-28',
    })
    expect(JSON.parse(String(init.body))).toEqual({
      id: 1, jsonrpc: '2.0', method: 'tools/call', params: {
        name: 'get_record', arguments: { resource: 'notes', key: 1 },
        _meta: {
          'io.modelcontextprotocol/clientCapabilities': {}, 'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          'io.modelcontextprotocol/clientInfo': { name: 'protobase', version: '1.0.0' },
        },
      },
    })
  })

  it('binds an answer to the connection, workspace, endpoint and call and sends only the answer that was requested', async () => {
    const { call, client, resolve, send, target } = setup()
    send.mockResolvedValueOnce(ask())
    const { requestState, inputRequests } = await call('create_record', write)
    expect(inputRequests.question.params.message).toBe('Save?')
    expect(requestState).not.toBe('app-state')
    const question = { action: 'accept', content: { approve: true } }
    const answer = { requestState, inputResponses: { question, unrelated: { action: 'decline' } } }
    const invalid = refusal('approval is invalid')
    expect(await client('two').call('create_record', write, answer)).toMatchObject(invalid)
    expect(await call('create_record', { ...write, protobase_url: 'other.example.com' }, answer)).toMatchObject(invalid)
    expect(await call('create_record', { ...write, data: {} }, answer)).toMatchObject(invalid)
    resolve.mockResolvedValueOnce({ ...target, endpoint: origin + '/other' })
    expect(await call('create_record', write, answer)).toMatchObject(invalid)
    expect(await call('create_record', write, { ...answer, requestState: 'wrong' })).toMatchObject(invalid)
    resolve.mockResolvedValueOnce('unchosen')
    expect(await call('create_record', write, answer)).toMatchObject(refusal('not chosen'))
    expect(send).toHaveBeenCalledTimes(1)
    expect((await call('create_record', write, answer)).content[0].text).toBe('ok')
    const { params } = JSON.parse(String(send.mock.calls[1]![1].body))
    expect(params.requestState).toBe('app-state')
    expect(params.inputResponses).toEqual({ question })
  })

  it('keeps an app refusal intact and refuses a request for client resources', async () => {
    const { call, send } = setup()
    const denied = { content: [{ type: 'text', text: 'Denied' }], isError: true }
    send.mockResolvedValueOnce(result({ ...denied, resultType: 'complete' }))
    expect(await call('create_record', write)).toMatchObject(denied)
    send.mockResolvedValueOnce(result(inputRequired({ inputRequests: { other: inputRequired.listRoots() }, requestState: 'app-state' })))
    expect(await call('create_record', write)).toMatchObject({ isError: true, resultType: 'complete' })
  })

  it('keeps challenges local to the app and hides host failures', async () => {
    const { call, send, resolve, accessToken, target, report } = setup()
    const refusal = { error: 'invalid_token', error_description: 'Sign in again' }
    send.mockResolvedValueOnce(Response.json(refusal, { status: 401, headers: { 'www-authenticate': 'Bearer realm="app"' } }))
    expect(await call('list_resources', address)).toMatchObject({ isError: true, content: [{ text: JSON.stringify(refusal) }] })
    const lookupError = new Error('private directory details')
    const tokenError = new Error('private token details')
    resolve.mockRejectedValueOnce(lookupError).mockResolvedValueOnce({ ...target, endpoint: 'http://work.example.com/mcp' })
    accessToken.mockRejectedValueOnce(tokenError)
    for (let i = 0; i < 3; i++) {
      expect(await call('list_resources', address)).toMatchObject({ isError: true, content: [{ text: 'Could not get workspace access for this connection.' }] })
    }
    expect(report.mock.calls).toEqual([[lookupError], [tokenError]])
    expect(accessToken).toHaveBeenCalledTimes(2)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('reports list and approval wrapping failures privately without implying a write may have run', async () => {
    const { call, list, send, report, readSecret } = setup()
    const listError = new Error('private list details')
    const wrapError = new Error('private key details')
    list.mockRejectedValueOnce(listError)
    readSecret.mockRejectedValueOnce(wrapError)
    send.mockResolvedValueOnce(ask())
    const failure = { isError: true, content: [{ text: 'Could not get workspace access for this connection.' }] }
    expect(await call('list_protobase_urls', {})).toMatchObject(failure)
    expect(await call('create_record', write)).toMatchObject(failure)
    expect(report.mock.calls).toEqual([[listError], [wrapError]])
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('does not report the client cancelling an outstanding request', async () => {
    const { request, send, report } = setup()
    const client = new AbortController()
    send.mockImplementationOnce(async (_, { signal }) => {
      client.abort()
      signal!.throwIfAborted()
      return complete('unexpected')
    })
    const response = await request('list_resources', address, {}, {}, client.signal)
    expect(response.status).toBe(499)
    expect(send.mock.calls[0]![1].signal!.aborted).toBe(true)
    expect(report).not.toHaveBeenCalled()
  })

  it('rejects redirects, malformed and oversized replies, and reports uncertainty on timeout without retry', async () => {
    const { call, send, report } = setup()
    const timeout = new DOMException('secret detail', 'TimeoutError')
    send.mockResolvedValueOnce(Response.redirect('https://elsewhere.example.com'))
      .mockResolvedValueOnce(Response.json({ jsonrpc: '2.0', id: 2, result: { resultType: 'complete', content: [] } }))
      .mockResolvedValueOnce(complete('x'.repeat(4 * 1024 * 1024)))
      .mockRejectedValueOnce(timeout)
    for (let i = 0; i < 3; i++) expect(await call('list_resources', address)).toMatchObject(refusal('usable response'))
    expect(await call('create_record', write)).toMatchObject(refusal('outcome of this change is unknown. Read the affected records before trying again.'))
    expect(send).toHaveBeenCalledTimes(4)
    expect(report).toHaveBeenCalledTimes(4)
    expect(report).toHaveBeenLastCalledWith(timeout)
  })
})
