import { afterEach, expect, it, vi } from 'vitest'
import { signInPath, authorizeRoute } from '@protobase/schema'
import { forgetAuthorizeSecret, keepAuthorizeSecret, noteCodeSent, takeAuthorizeSecret, wasCodeSent } from './authorize-secret'

afterEach(() => vi.unstubAllGlobals())

const tab = () => {
  const rows = new Map<string, string>()
  const kept = { getItem: (key: string) => rows.get(key) ?? null, setItem: (key: string, value: string) => void rows.set(key, value), removeItem: (key: string) => void rows.delete(key) }
  const history = { state: { at: 1 }, replaceState: vi.fn() }
  return { kept, history, open: (hash: string) => takeAuthorizeSecret({ hash, pathname: '/app/-/authorize', search: '' }, history, kept) }
}

it('takes the secret out of the address at once, and keeps it in the tab', () => {
  const { history, open } = tab()
  expect(open('#s3cret')).toBe('s3cret')
  expect(history.replaceState).toHaveBeenCalledWith({ at: 1 }, '', '/app/-/authorize')
  // Back from signing in, whose address names the page alone.
  expect(signInPath({ next: authorizeRoute })).not.toContain('s3cret')
  expect(open('')).toBe('s3cret')
})

it('opens the newest link, goes on with what takes its place, and forgets one that is used', () => {
  const { kept, open } = tab()
  open('#first')
  expect(open('#second')).toBe('second')
  keepAuthorizeSecret('ticket', kept)
  expect(open('')).toBe('ticket')
  forgetAuthorizeSecret(kept)
  expect(open('')).toBeUndefined()
})

it('takes the secret out of the address and goes on when the tab has no room to keep it', () => {
  const { kept, history } = tab()
  const full = { ...kept, setItem: () => { throw new DOMException('Full', 'QuotaExceededError') } }
  keepAuthorizeSecret('before', kept)
  expect(takeAuthorizeSecret({ hash: '#s3cret', pathname: '/-/authorize', search: '' }, history, full)).toBe('s3cret')
  expect(history.replaceState).toHaveBeenCalledOnce()
  // Back from signing in, on the same page load.
  expect(takeAuthorizeSecret({ hash: '', pathname: '/-/authorize', search: '' }, history, full)).toBe('s3cret')
  // A reload does not go back to the link before it.
  expect(kept.getItem('protobase-authorize-link')).toBeNull()
  forgetAuthorizeSecret(full)
  expect(takeAuthorizeSecret({ hash: '', pathname: '/-/authorize', search: '' }, history, full)).toBeUndefined()
})

it('takes the secret out of the address and goes on when the browser blocks the storage of the tab', () => {
  vi.stubGlobal('window', { get sessionStorage() { throw new DOMException('Blocked', 'SecurityError') } })
  const { history } = tab()
  const open = (hash: string) => takeAuthorizeSecret({ hash, pathname: '/-/authorize', search: '' }, history)
  expect(open('#s3cret')).toBe('s3cret')
  expect(history.replaceState).toHaveBeenCalledOnce()
  // Back from signing in, on the same page load.
  expect(open('')).toBe('s3cret')
  noteCodeSent('s3cret')
  expect(wasCodeSent('s3cret')).toBe(true)
  forgetAuthorizeSecret()
  expect([open(''), wasCodeSent('s3cret')]).toEqual([undefined, false])
})

it('remembers which link emailed its code until it is used', () => {
  const { kept } = tab()
  noteCodeSent('first', kept)
  expect([wasCodeSent('first', kept), wasCodeSent('second', kept)]).toEqual([true, false])
  forgetAuthorizeSecret(kept)
  expect(wasCodeSent('first', kept)).toBe(false)
})
