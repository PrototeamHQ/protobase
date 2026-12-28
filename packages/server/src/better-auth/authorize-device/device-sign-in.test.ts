import { expect, it } from 'vitest'
import { asksForLink } from './device-sign-in'

it('gives a link only to a sign-in of a device provider that asks for one', () => {
  const asks = (body: unknown, path = '/sign-in/social') => asksForLink(path, body, ['central'])
  expect(asks({ provider: 'central', deviceLink: true })).toBe(true)
  // The phone app, which shows the second step itself, asks for none.
  expect(asks({ provider: 'central' })).toBe(false)
  expect(asks({ provider: 'central', deviceLink: 'true' })).toBe(false)
  expect(asks({ provider: 'github', deviceLink: true })).toBe(false)
  expect(asks({ provider: 'central', deviceLink: true }, '/sign-in/email')).toBe(false)
  expect(asks(undefined)).toBe(false)
})
