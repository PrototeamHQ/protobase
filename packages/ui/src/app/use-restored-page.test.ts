import { describe, expect, it } from 'vitest'
import { readerNow } from './use-restored-page'

const sam = { id: 'sam', email: 'sam@example.test', name: 'Sam', role: null }
const sessionOf = (user: typeof sam | undefined, organization: string | undefined) => ({
  session: async () => user,
  organizations: { current: async () => ({ organization: organization === undefined ? null : { id: organization, name: organization, slug: organization, logo: null }, globalRoles: [] }) as never },
})

describe('readerNow', () => {
  it('names the person the server says is signed in', async () => {
    expect(await readerNow(sessionOf(sam, undefined), false)).toBe('user:sam')
  })

  it('names the organization they work in where the app has them', async () => {
    expect(await readerNow(sessionOf(sam, 'acme'), true)).not.toBe(await readerNow(sessionOf(sam, 'beta'), true))
  })

  it('names nobody a visitor, whom a page drawn for a person is not for', async () => {
    expect(await readerNow(sessionOf(undefined, 'acme'), true)).toBe('state:visitor')
  })
})
