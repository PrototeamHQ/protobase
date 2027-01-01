import { describe, expect, it } from 'vitest'
import { readUnsubscribeToken, signUnsubscribeToken, unsubscribeKey } from './unsubscribe-token'

const key = await unsubscribeKey('test secret')
const target = { recipient: 'ada@example.com', topic: 'newsletter' }

// The token with its payload swapped for another target's, its signature kept.
const withPayloadOf = async (token: string, other: typeof target) => `${(await signUnsubscribeToken(key, other)).split('.')[0]}.${token.split('.')[1]}`

describe('unsubscribe tokens', () => {
  it('read back the recipient, lower-cased, and the topic they were signed for', async () => {
    expect(await readUnsubscribeToken(key, await signUnsubscribeToken(key, { recipient: 'Ada@Example.com', topic: 'newsletter' }))).toEqual(target)
  })

  it('refuse a changed recipient or topic', async () => {
    const token = await signUnsubscribeToken(key, target)
    expect(await readUnsubscribeToken(key, await withPayloadOf(token, { ...target, recipient: 'bob@example.com' }))).toBeUndefined()
    expect(await readUnsubscribeToken(key, await withPayloadOf(token, { ...target, topic: 'digest' }))).toBeUndefined()
  })

  it('refuse a changed signature, one of another secret, and what is no token', async () => {
    const token = await signUnsubscribeToken(key, target)
    const signature = token.split('.')[1]!
    expect(await readUnsubscribeToken(key, `${token.split('.')[0]}.${signature.slice(0, -2)}AA`)).toBeUndefined()
    expect(await readUnsubscribeToken(key, await signUnsubscribeToken(await unsubscribeKey('another secret'), target))).toBeUndefined()
    for (const garbage of ['', 'abc', `${token}.extra`, `.${signature}`]) expect(await readUnsubscribeToken(key, garbage)).toBeUndefined()
  })

  it('still read from a link mailed before an upgrade', async () => {
    // Made by the signer on Node's crypto that this one replaced.
    const mailed = 'WyJ6b8OrQGV4YW1wbGUuY29tIiwibmV3c2xldHRlciJd.CGku1U75JwIpEdbL8eR6zaIUrOIofkXw2DqPwUlHykE'
    const zoe = { recipient: 'zoë@example.com', topic: 'newsletter' }
    expect(await readUnsubscribeToken(key, mailed)).toEqual(zoe)
    expect(await signUnsubscribeToken(key, zoe)).toBe(mailed)
  })

  it('are safe in a URL path', async () => {
    expect(await signUnsubscribeToken(key, target)).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/)
  })
})
