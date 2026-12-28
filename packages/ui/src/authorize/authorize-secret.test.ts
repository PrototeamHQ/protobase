import { expect, it, vi } from 'vitest'
import { signInPath, authorizeRoute } from '@protobase/schema'
import { forgetAuthorizeSecret, keepAuthorizeSecret, takeAuthorizeSecret } from './authorize-secret'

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
