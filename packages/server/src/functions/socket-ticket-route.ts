import { Hono } from 'hono'
import { badRequest, notFound } from '../problem'
import type { AdminEnv } from '../types'
import type { ApiFunction } from './define-function'
import { functionGate, requireCaller, type FunctionAccess } from './function-gate'
import { readJson } from './read-json'
import { socketParams } from './socket-params'
import { sealSocketTicket } from './socket-ticket'

/** The request's JSON body; one with none asks for a ticket without params. */
const bodyOf = async (request: Request): Promise<unknown> => ((await request.clone().text()) === '' ? {} : readJson(request))

/**
 * `POST /:name` with `{ params }`: `{ ticket }`, a socket ticket for the function `name`'s socket, sealing the caller's
 * own credential and the socket's params (`sealSocketTicket`), for a page that holds none, such as a sandboxed frame.
 * Only a caller the function's own gate lets call it gets one, as its socket would refuse any other, and only with
 * params its query schema takes (`socketParams`); the ticket is no use for anything else. No cache may keep it.
 */
export const socketTicketRoutes = (functions: Readonly<Record<string, ApiFunction>>, access: FunctionAccess, secret: string) => {
  const app = new Hono<AdminEnv>()
  app.post('/:name', async (c) => {
    const name = c.req.param('name')
    const fn = Object.hasOwn(functions, name) ? functions[name]! : undefined
    if (!fn) throw notFound(`There is no function "${name}"`)
    if ('target' in fn.options) throw badRequest('invalid-socket-target', 'A targeted function cannot open a socket')
    await requireCaller(name, functionGate(name, fn.options, access), fn.options, c.get('session'))
    const body = await bodyOf(c.req.raw)
    const given = typeof body === 'object' && body !== null && 'params' in body ? body.params : undefined
    const params = await socketParams(name, fn, given)
    const ticket = await sealSocketTicket(secret, name, c.req.raw.headers, Object.keys(params).length > 0 ? { params } : {})
    return c.json({ ticket }, 200, { 'Cache-Control': 'no-store' })
  })
  return app
}
