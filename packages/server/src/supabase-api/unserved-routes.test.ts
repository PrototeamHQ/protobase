import { describe, expect, it } from 'vitest'
import { apiOff, noApiKey, unservedRoutes } from './unserved-routes'

const answer = async (app: ReturnType<typeof unservedRoutes>, path: string, init?: RequestInit) => {
  const response = await app.request(path, init)
  return { status: response.status, body: await response.json() }
}

const offText = `${apiOff.message}: ${apiOff.hint}`

describe('unservedRoutes while the API is off', () => {
  const app = unservedRoutes(apiOff)

  it("answers from() and rpc() with PostgREST's error, naming the setting in its hint", async () => {
    const expected = { status: 404, body: { code: 'PGRST125', details: null, hint: apiOff.hint, message: apiOff.message } }
    expect(await answer(app, '/rest/v1/todos?select=id')).toEqual(expected)
    expect(await answer(app, '/rest/v1/rpc/take_inventory_items', { method: 'POST', body: '{}' })).toEqual(expected)
    expect(apiOff.hint).toBe("Set supabaseApi: true in protobase.config.ts to serve /api/sb, or supabaseApi: { rpc: ['function_name'] } to let rpc() call those functions of the public schema too")
  })

  it("answers storage with Storage's error, and auth with GoTrue's", async () => {
    expect(await answer(app, '/storage/v1/object/list/avatars', { method: 'POST' })).toEqual({ status: 400, body: { statusCode: '404', code: 'NotFound', error: 'not_found', message: offText } })
    expect(await answer(app, '/auth/v1/token?grant_type=password', { method: 'POST' })).toEqual({ status: 404, body: { code: 404, error_code: 'not_found', msg: offText } })
  })

  it('answers Realtime and functions with the message, and leaves any other path to the routes after it', async () => {
    for (const path of ['/realtime/v1/websocket?apikey=x', '/functions/v1/hello']) expect(await answer(app, path)).toEqual({ status: 404, body: { code: 'NOT_FOUND', message: offText } })
    expect(await (await app.request('/meta')).text()).toBe('404 Not Found')
  })
})

describe('unservedRoutes while the API has no key', () => {
  const app = unservedRoutes(noApiKey, ['rest', 'realtime', 'storage'])

  it('answers the parts that need a key, naming where it goes, and leaves the rest to their own routes', async () => {
    expect(await answer(app, '/rest/v1/todos')).toEqual({ status: 404, body: { code: 'PGRST125', details: null, hint: noApiKey.hint, message: noApiKey.message } })
    expect((await app.request('/auth/v1/settings')).status).toBe(404)
    expect(await (await app.request('/auth/v1/settings')).text()).toBe('404 Not Found')
    expect(noApiKey.hint).toBe("Set apiKeys in protobase.config.ts, or PROTOBASE_PUBLISHABLE_KEY or PROTOBASE_SECRET_KEY in the app's environment")
  })
})
