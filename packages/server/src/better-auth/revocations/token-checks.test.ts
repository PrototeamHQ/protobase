import { describe, expect, it } from 'vitest'
import { checksDatabase, tokenChecks } from './token-checks'

const store = () => Promise.reject(new Error('not read'))

describe('auth.tokens', () => {
  it('checks against the revocations by default, and in the database for every token or the listed roles', () => {
    expect(tokenChecks(undefined, store)).toMatchObject({ check: 'revocations', databaseRoles: [] })
    expect(checksDatabase(tokenChecks({}, store), ['admin'])).toBe(false)
    expect(checksDatabase(tokenChecks({ check: 'database' }, store), ['sales'])).toBe(true)
    const admins = tokenChecks({ databaseRoles: ['admin'] }, store)
    expect(checksDatabase(admins, ['sales', 'admin'])).toBe(true)
    expect(checksDatabase(admins, ['sales'])).toBe(false)
  })

  it('refuses a check it does not know', () => {
    expect(() => tokenChecks({ check: 'cache' as never }, store)).toThrow(`auth.tokens.check is "cache": it takes 'revocations' or 'database'`)
  })
})
