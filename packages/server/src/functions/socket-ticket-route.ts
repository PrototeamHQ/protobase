import { Hono } from 'hono'
import { notFound } from '../problem'
import type { AdminEnv } from '../types'
import type { ResolveOptions } from '@protobase/schema'
import type { ApiFunction } from './define-function'
import { functionGate, requireCaller } from './function-gate'
import { sealSocketTicket } from './socket-ticket'

/**
 * `POST /:name`: `{ ticket }`, a socket ticket for the function `name`'s socket, sealing the caller's own credential
 * (`sealSocketTicket`), for a page that holds none, such as a sandboxed frame. Only a caller the function's own gate lets
 * call it gets one, as its socket would refuse any other; the ticket is no use for anything else. No cache may keep it.
 */
export const socketTicketRoutes = (functions: Readonly<Record<string, ApiFunction>>, access: ResolveOptions, secret: string) => {
  const app = new Hono<AdminEnv>()
  app.post('/:name', async (c) => {
    const name = c.req.param('name')
    const fn = Object.hasOwn(functions, name) ? functions[name]! : undefined
    if (!fn) throw notFound(`There is no function "${name}"`)
    await requireCaller(name, functionGate(name, fn.options, access), fn.options, c.get('session'))
    return c.json({ ticket: await sealSocketTicket(secret, name, c.req.raw.headers) }, 200, { 'Cache-Control': 'no-store' })
  })
  return app
}
