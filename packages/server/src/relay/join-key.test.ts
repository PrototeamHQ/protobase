import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { joinKey, joinKeySession } from './join-key'

const ticketKey = 'join-key-test-ticket-key-0123456789ab'

describe('joinKey', () => {
  it("proves a visitor's anonymous session, and nothing made with another key or changed", async () => {
    const key = await joinKey(ticketKey, 'anonymous:1f2e')
    expect(await joinKeySession(ticketKey, key)).toBe('anonymous:1f2e')
    expect(await joinKeySession('another-ticket-key-0123456789abcdefgh', key)).toBeUndefined()
    expect(await joinKeySession(ticketKey, key.replace('1f2e', '1f2f'))).toBeUndefined()
    expect(await joinKeySession(ticketKey, 'anonymous:1f2e')).toBeUndefined()
  })
})

it('signs with a key of its own, never the ticket key itself', async () => {
  const raw = createHmac('sha256', ticketKey).update('supabase join:anonymous:1f2e').digest('base64url')
  expect(await joinKeySession(ticketKey, `anonymous:1f2e.${raw}`)).toBeUndefined()
})
