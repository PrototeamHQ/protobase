// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { AuthError, createStaticSession, NetworkError, type AuthSession, type AuthUser } from '@protobase/client'
import { Router } from '../app/router'
import { StartCacheProvider } from '../data/start-cache/start-cache'
import { AuthProvider, useAuth, type AuthApi } from './auth-provider'
import { RedeemCode } from './redeem-code'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
;(globalThis as { indexedDB?: unknown }).indexedDB ??= { open: () => ({}) }

const user: AuthUser = { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' }
const base = createStaticSession('test-token', user)
const status = async () => ({ ...(await base.status()), signIn: { redeem: [{ param: 'access', path: '/api/functions/redeem' }] } })

// The page opened at a link with a code, by a browser whose start cache holds a session unless `cached` is false
const open = async (own: Partial<AuthSession>, { cached = true } = {}) => {
  const traded: string[] = []
  const session = { ...base, status, redeem: async (_path: string, code: string) => { traded.push(code); throw new AuthError('Gone', 410) }, ...own } as AuthSession
  const kept = { user, status: await status() }
  const cache = { session: () => (cached ? kept : undefined), queries: () => undefined, saveSession: async () => {}, saveQueries: async () => {}, clear: async () => {} }
  let api: AuthApi
  const Seen = () => {
    api = useAuth()
    return <p>{api.state.kind}</p>
  }
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  await act(async () =>
    root.render(
      <StartCacheProvider value={cache as never}>
        <AuthProvider session={session}>
          <Router initialUrl="/invoices?access=CODE">
            <RedeemCode>
              <Seen />
            </RedeemCode>
          </Router>
        </AuthProvider>
      </StartCacheProvider>,
    ),
  )
  await settle()
  return { traded, api: () => api, text: () => host.textContent, unmount: () => act(() => root.unmount()) }
}
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
const noSession = { session: async () => undefined }

describe('a sign-in code in the address', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('is traded once when no one is signed in, and when the server finds the kept session ended', async () => {
    for (const cached of [false, true]) {
      const page = await open(noSession, { cached })
      expect(page.traded).toEqual(['CODE'])
      expect(page.text()).toContain('This link could not be used')
      await page.unmount()
    }
  })

  it('is traded when a call of the app finds the kept session ended before the check answers', async () => {
    const page = await open({ status: () => new Promise(() => {}) })
    expect(page.traded).toEqual([])
    await act(async () => page.api().markSignedOut())
    await settle()
    expect(page.traded).toEqual(['CODE'])
    await page.unmount()
  })

  it.each<[string, Partial<AuthSession>]>([
    ['the check confirmed the session', {}],
    ['the check got no answer', { status: () => Promise.reject(new NetworkError()) }],
    ['the check has not answered yet', { status: () => new Promise(() => {}) }],
  ])('is not traded by signing out after %s', async (_, own) => {
    const page = await open(own)
    expect(page.text()).toBe('signed-in')
    await act(async () => page.api().signOut())
    await settle()
    expect(page.text()).toBe('signed-out')
    expect(page.traded).toEqual([])
    await page.unmount()
  })

  it("says nothing of a failed trade once the person signed in another way and out again", async () => {
    const page = await open({ ...noSession, signIn: async () => ({ kind: 'signed-in', user }) as never }, { cached: false })
    expect(page.text()).toContain('This link could not be used')
    await act(async () => page.api().signIn('ana@lab.example', 'secret'))
    await settle()
    expect(page.text()).toBe('signed-in')
    await act(async () => page.api().signOut())
    await settle()
    expect(page.text()).toBe('signed-out')
    expect(page.traded).toEqual(['CODE'])
    await page.unmount()
  })
})
