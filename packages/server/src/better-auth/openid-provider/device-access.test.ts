import { describe, expect, it, vi } from 'vitest'
import type { Session } from '../../types'
import type { AdminAuth } from '../create-auth'
import { parseAudiencePattern } from './audience-patterns'
import { deviceCaller, deviceProvider, noProvider } from './device-access'

const audience = 'https://app.example.com'
const audiences = [parseAudiencePattern(audience)]
const user = { id: 'person', roles: ['admin'] }
const browser = { user, signIn: { staff: false, session: 'browser' } }
const client = { id: 'client', scopes: ['mcp'], consentId: 'consent' }
const target = { audience, consentId: client.consentId }
const denied = { status: 403, slug: 'device-connection-required' }

const sessions = () => ({
  browser: vi.fn(async (userId, id) => userId === user.id && id === 'browser'),
  connection: vi.fn(async (userId, id) => {
    if (userId === user.id && id === client.consentId) return { clientId: client.id, sessionId: 'connection' }
  }),
})

describe('device calls on the OpenID provider', () => {
  it('offers only the five calls and reports missing provider configuration on use', async () => {
    const auth = { openIdProvider: false, get $context() { throw new Error('Unexpected auth lookup') } } as unknown as AdminAuth
    const methods = deviceProvider(auth)?.(browser, 'function') ?? noProvider
    expect(Object.keys(methods).sort()).toEqual(['chooseDeviceRole', 'issueDeviceToken', 'sendDeviceCode', 'signInDevice', 'verifyDeviceCode'])
    await expect(methods.signInDevice({ ...target, provider: 'central' })).rejects.toThrow('auth.openIdProvider')
  })

  it('refuses malformed consent ids on a UUID store before querying it', async () => {
    const auth = {
      openIdProvider: true, deviceAudiences: audiences,
      mcp: { resources: ['https://identity.example.com/api/mcp'], openId: { clients: [], audiences } },
      $context: Promise.resolve({ options: { advanced: { database: { generateId: 'uuid' } } } }),
    } as unknown as AdminAuth
    const tool = deviceProvider(auth)!({ user, client }, 'mcp')
    expect(Object.keys(tool).sort()).toEqual(Object.keys(noProvider).sort())
    await expect(tool.issueDeviceToken({ audience }, 'access')).rejects.toMatchObject(denied)
    await expect(tool.issueDeviceToken({ audience }, 'unknown' as never)).rejects.toThrow("Expected 'sign-in' or 'access'")
  })

  it('uses the live browser session for its own ID token only and ignores supplied identifiers', async () => {
    const store = sessions()
    const resolve = deviceCaller(browser, 'function', audiences, store)
    const input = { audience, userId: 'other', sessionId: 'other', connectionId: 'other' }
    expect(await resolve(input, true)).toEqual({ audience, userId: user.id, sessionId: 'browser', connectionId: 'browser:browser' })
    await expect(resolve(input)).rejects.toMatchObject(denied)
    await expect(resolve({ audience, consentId: '' }, true)).rejects.toMatchObject(denied)
    expect(store.connection).not.toHaveBeenCalled()
  })

  it('binds a browser approval and the tool to the same connection, even if app code changes its context', async () => {
    const store = sessions()
    const session = { user: { ...user }, client: { ...client } }
    const tool = deviceCaller(session, 'mcp', audiences, store)
    const approve = deviceCaller(browser, 'function', audiences, store)
    session.client.consentId = 'other'
    session.user.id = 'other'
    const supplied = { audience, userId: 'other', sessionId: 'other', connectionId: 'other' }
    const expected = { audience, userId: user.id, sessionId: 'connection', connectionId: client.consentId }
    expect(await approve({ ...supplied, consentId: client.consentId }, true)).toEqual(expected)
    expect(await tool(supplied)).toEqual(expected)
    await expect(tool({ audience, consentId: 'other' })).rejects.toMatchObject(denied)
    expect(store.connection.mock.calls).toEqual([[user.id, client.consentId], [user.id, client.consentId]])
  })

  it.each([
    ['a CLI token', { user }],
    ['a named CLI token', { user, client: { id: 'host-client:script', scopes: ['api', 'mcp'] } }],
    ['a personal access token', { user, accessToken: { id: 'token', expiresAt: Infinity }, client: { id: 'personal-access-token:token', scopes: ['mcp'] } }],
    ['staff acting for the person', { user, signIn: { ...browser.signIn, staff: true } }],
    ['a visitor', { ...browser, anonymous: true }],
    ['a grant with only API scope', { user, client: { ...client, scopes: ['api'] } }],
    ['a sign-in with no session', { user, signIn: { staff: false } }],
  ] satisfies [string, Session][])('refuses %s', async (_, session) => {
    const store = sessions()
    const fn = deviceCaller(session, 'function', audiences, store)
    await expect(fn({ audience }, true)).rejects.toMatchObject(denied)
    await expect(fn(target)).rejects.toMatchObject(denied)
    await expect(deviceCaller(session, 'mcp', audiences, store)({ audience })).rejects.toMatchObject(denied)
    expect(store.browser).not.toHaveBeenCalled()
    expect(store.connection).not.toHaveBeenCalled()
  })

  it('refuses another person’s consent and a connection that ends between steps', async () => {
    const store = sessions()
    const fn = deviceCaller(browser, 'function', audiences, store)
    const other = deviceCaller({ ...browser, user: { ...user, id: 'other' } }, 'function', audiences, store)
    store.browser.mockResolvedValue(true)
    await expect(other(target)).rejects.toMatchObject(denied)
    expect(store.connection).toHaveBeenCalledWith('other', client.consentId)
    await fn(target)
    store.connection.mockResolvedValue(undefined)
    await expect(fn(target)).rejects.toMatchObject(denied)
    await expect(deviceCaller({ user, client }, 'mcp', audiences, store)({ audience })).rejects.toMatchObject(denied)
  })

  it('refuses an ended browser, a mismatched client and a grant calling a function', async () => {
    const store = sessions()
    store.browser.mockResolvedValue(false)
    const fn = deviceCaller(browser, 'function', audiences, store)
    await expect(fn(target)).rejects.toMatchObject(denied)
    await expect(fn({ audience }, true)).rejects.toMatchObject(denied)
    await expect(deviceCaller({ user, client }, 'function', audiences, store)(target)).rejects.toMatchObject(denied)
    const tool = deviceCaller({ user, client: { ...client, id: 'other' } }, 'mcp', audiences, store)
    await expect(tool({ audience })).rejects.toMatchObject(denied)
  })

  it('refuses an unlisted origin before any step reaches the app', async () => {
    const store = sessions()
    const fn = deviceCaller(browser, 'function', audiences, store)
    const tool = deviceCaller({ user, client }, 'mcp', audiences, store)
    const outside = { audience: 'https://other.example.com' }
    const refused = { status: 403, slug: 'device-audience' }
    await expect(fn(outside, true)).rejects.toMatchObject(refused)
    await expect(fn({ ...target, ...outside })).rejects.toMatchObject(refused)
    await expect(tool(outside)).rejects.toMatchObject(refused)
    expect(store.connection).not.toHaveBeenCalled()
  })
})
