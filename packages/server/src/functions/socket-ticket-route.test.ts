import { Hono } from 'hono'
import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { resource } from '@protobase/schema'
import { createErrorHandler } from '../error-handler'
import type { AdminEnv } from '../types'
import { defineFunction } from './define-function'
import { socketTicketRoutes } from './socket-ticket-route'
import { ticketedRequest } from './socket-ticket'

const secret = 'test-secret-test-secret-test-secret-1234'
const accept = defineFunction((_request, context) => context.acceptWebSocket({}))
const functions = {
  'vm-console': defineFunction({ roles: ['admin'], query: z.object({ vm_id: z.uuid() }) }, (_request, context) => context.acceptWebSocket({})),
  logs: accept,
  publish: defineFunction({ target: 'id', capability: resource('apps').actionCapabilities({ deploy: 'Deploy' }).actionCapability('deploy'), body: z.object({ id: z.number() }) }, () => new Response()),
}

const serve = () => {
  const app = new Hono<AdminEnv>()
  app.onError(createErrorHandler(vi.fn()))
  app.use(async (c, next) => {
    c.set('session', { user: { id: 'bob', roles: ['admin'] } })
    await next()
  })
  app.route('/', socketTicketRoutes(functions, {}, secret))
  return app
}

const ask = (fn: string, body?: unknown) =>
  serve().request(`/${fn}`, { method: 'POST', headers: { cookie: 'session=abc', 'content-type': 'application/json' }, ...(body !== undefined && { body: JSON.stringify(body) }) })

const vmId = '0e8f6a52-7d34-4c1e-9b1a-2f5d6c7e8a90'
const upgrade = new Request('https://app.example.com/api/functions/vm-console', { headers: { upgrade: 'websocket' } })

describe('socketTicketRoutes', () => {
  it('refuses a targeted function before issuing a ticket', async () => {
    const response = await ask('publish', { params: { id: 1 } })
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ detail: 'A targeted function cannot open a socket' })
  })

  it("seals the params the function's query schema takes into its ticket", async () => {
    const answer = await ask('vm-console', { params: { vm_id: vmId } })
    expect(answer.status).toBe(200)
    expect(answer.headers.get('cache-control')).toBe('no-store')
    const { ticket } = (await answer.json()) as { ticket: string }
    expect(new URL((await ticketedRequest(secret, upgrade, 'vm-console', ticket)).url).searchParams.get('vm_id')).toBe(vmId)
  })

  it('refuses params its query schema refuses, or misses, and any to a function that declares none', async () => {
    expect(await (await ask('vm-console', { params: { vm_id: 'not-a-uuid' } })).json()).toMatchObject({ status: 400, type: 'urn:protobase:problem:invalid-params', errors: [{ field: 'vm_id' }] })
    expect(await (await ask('vm-console')).json()).toMatchObject({ status: 400, type: 'urn:protobase:problem:invalid-params', errors: [{ field: 'vm_id' }] })
    expect(await (await ask('vm-console', { params: { vm_id: 3 } })).json()).toMatchObject({ status: 400, type: 'urn:protobase:problem:invalid-params' })
    expect(await (await ask('logs', { params: { level: 'debug' } })).json()).toMatchObject({ status: 400, type: 'urn:protobase:problem:invalid-params', detail: 'logs declares no params: give its query schema to take some' })
  })

  it('gives a ticket without params to a function that takes none, with or without a body', async () => {
    expect((await ask('logs')).status).toBe(200)
    expect((await ask('logs', {})).status).toBe(200)
    expect((await ask('chat')).status).toBe(404)
  })
})
