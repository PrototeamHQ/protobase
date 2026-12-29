import { expect, it } from 'vitest'
import { authorizeLink } from './authorize-address'

it('keeps the secret in the fragment, which no server, log or Referer gets', () => {
  const link = new URL(authorizeLink('https://app.example.com', 'S3cret_-'))
  expect([link.pathname, link.search, link.hash]).toEqual(['/-/authorize', '', '#S3cret_-'])
})
