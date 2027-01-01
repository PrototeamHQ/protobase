import { expect, it } from 'vitest'
import { bearerToken } from './bearer-token'

it('reads the token of a bearer header, its scheme in any case, and none of any other', () => {
  expect(bearerToken('Bearer abc')).toBe('abc')
  expect(bearerToken('bearer abc')).toBe('abc')
  expect(bearerToken('BEARER  abc')).toBe('abc')
  for (const header of [undefined, null, '', 'abc', 'Bearer', 'Bearer ', 'Bearer abc def', 'Bearer abc\tdef', 'Bearerabc', 'Basic abc', 'DPoP abc']) expect(bearerToken(header)).toBeUndefined()
})
