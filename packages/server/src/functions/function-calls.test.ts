import { describe, expect, it, vi } from 'vitest'
import { db } from '../../../../test-support/compile-sql'
import { resolveNames } from '../better-auth/names/resolve-names'
import { HttpProblem } from '../problem'
import { appScope } from '../organization-scope/app-scope'
import type { Session } from '../types'
import { defineFunction, type FunctionContext, type PublicFunctionContext } from './define-function'
import { functionCalls } from './function-calls'
import { noPersonalMail } from './routes'
import type { FunctionRecords } from './records'

const scope = appScope({ organizations: true, names: resolveNames({ schema: 'auth', modules: ['auth', 'organizations'] }) })
const ann: Session = { user: { id: 'ann', roles: ['sales'] }, tenant: 'acme', organization: { id: 'acme', role: 'member' }, client: { id: 'client', scopes: ['mcp'] } }
const bob: Session = { user: { id: 'bob', roles: ['admin'] } }

const seen: Array<FunctionContext | PublicFunctionContext> = []
const functions = {
  'send-invoice': defineFunction({ roles: ['sales'] }, async (request, context) => {
    seen.push(context)
    return Response.json({ sent: (await request.json()) as unknown, by: context.session.user.id })
  }),
  preview: defineFunction({ public: true }, async (request, context) => {
    seen.push(context)
    return Response.json({ id: new URL(request.url).searchParams.get('id'), by: (await context.caller()).session.user.id })
  }),
}

const wake = vi.fn()
const calls = functionCalls({ functions, access: {}, db, scope, records: (session) => ({ as: session.user.id }) as unknown as FunctionRecords, channels: { broadcast: async () => {} }, live: { refresh: async () => {} }, decryptField: vi.fn(), personalMailer: noPersonalMail, wake })

const post = (body: unknown) => new Request('http://app.test/', { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'client/1' }, body: JSON.stringify(body) })

describe('functionCalls', () => {
  it('calls a function in process as the session, with the context its route gives, and wakes the dispatcher after', async () => {
    const response = await calls('send-invoice', post({ id: 7 }), ann)

    expect(await response.json()).toEqual({ sent: { id: 7 }, by: 'ann' })
    expect(seen.at(-1)).toMatchObject({ name: 'send-invoice', session: ann, records: { as: 'ann' } })
    expect(wake).toHaveBeenCalled()
    const { openIdProvider } = seen.at(-1) as FunctionContext
    await expect(openIdProvider.issueDeviceToken({ audience: 'https://app.example.com' }, 'sign-in')).rejects.toThrow('auth.openIdProvider')
  })

  it("refuses a caller the function's gate refuses with its 403 problem, before it runs", async () => {
    const count = seen.length
    await expect(calls('send-invoice', post({}), bob)).rejects.toMatchObject({ status: 403, slug: 'function-forbidden' })
    expect(seen).toHaveLength(count)
  })

  it('gives a public function the session as its caller when it asks', async () => {
    const response = await calls('preview', new Request('http://app.test/?id=7'), bob)
    expect(await response.json()).toEqual({ id: '7', by: 'bob' })
    expect(seen.at(-1)).not.toHaveProperty('openIdProvider')
  })

  it('refuses a name the app has no function for, and opens no socket', async () => {
    await expect(calls('constructor', post({}), ann)).rejects.toMatchObject({ status: 404 })
    const socket = defineFunction({ roles: ['sales'] }, (_request, context) => context.acceptWebSocket({}))
    const withSocket = functionCalls({ functions: { socket }, access: {}, db, scope, records: () => ({}) as FunctionRecords, channels: { broadcast: async () => {} }, live: { refresh: async () => {} }, decryptField: vi.fn(), personalMailer: noPersonalMail, wake })
    await expect(withSocket('socket', post({}), ann)).rejects.toBeInstanceOf(HttpProblem)
  })
})
