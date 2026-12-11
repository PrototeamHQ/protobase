import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { liveHeaders } from './live-headers'
import { asksLive } from './live-preference'

const app = new Hono().get('/', (c) => c.text(JSON.stringify(asksLive(c))))
const asks = async (path: string, prefer?: string) => (await app.request(path, prefer === undefined ? {} : { headers: { prefer } })).text()

describe('asksLive', () => {
  it('takes Prefer: live, alone or among other preferences', async () => {
    expect(await asks('/', 'live')).toBe('{}')
    expect(await asks('/', 'return=minimal, LIVE')).toBe('{}')
    expect(await asks('/', 'live; strict')).toBe('{}')
  })

  it('takes how often to hear from the every parameter, in its bounds', async () => {
    expect(await asks('/', 'live; every=1000')).toBe('{"every":1000}')
    expect(await asks('/', 'return=minimal, live;strict; every = 250')).toBe('{"every":250}')
    expect(await asks('/', 'live; every=50')).toBe('{}')
    expect(await asks('/', 'live; every=1.5')).toBe('{}')
  })

  it('takes ?live=1 where a page sets no headers', async () => {
    expect(await asks('/?live=1')).toBe('{}')
  })

  it('takes nothing else', async () => {
    expect(await asks('/')).toBe('false')
    expect(await asks('/', 'lively, return=live')).toBe('false')
    expect(await asks('/?live=true')).toBe('false')
  })
})

describe('liveHeaders', () => {
  it('always varies with Prefer, and names the token only when there is one', () => {
    expect(liveHeaders(undefined)).toEqual({ Vary: 'Prefer' })
    expect(liveHeaders('t')).toEqual({ Vary: 'Prefer', 'Preference-Applied': 'live', 'Protobase-Live': 't' })
  })
})
