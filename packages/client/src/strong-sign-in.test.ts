import { describe, expect, it } from 'vitest'
import { strongSignInAt } from './strong-sign-in'
import type { Transport } from './transport'

const answering = (body: unknown) => (async () => new Response(JSON.stringify(body))) as unknown as Transport

describe('strongSignInAt', () => {
  it("places the server's age of the sign-in on this device's clock, however far off that clock is", async () => {
    // The device is five minutes ahead: the sign-in two minutes ago by the server reads as two minutes ago here
    const now = () => Date.parse('2026-08-01T09:07:00Z')
    expect(await strongSignInAt(answering({ at: '2026-08-01T09:00:00.000Z', age: 120_000 }), now)()).toBe('2026-08-01T09:05:00.000Z')
  })

  it('takes the time as given from a server that answers no age, and null without a sign-in', async () => {
    expect(await strongSignInAt(answering({ at: '2026-08-01T09:00:00.000Z' }))()).toBe('2026-08-01T09:00:00.000Z')
    expect(await strongSignInAt(answering({ at: null }))()).toBeNull()
  })
})
