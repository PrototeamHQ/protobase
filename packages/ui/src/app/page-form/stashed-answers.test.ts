import { beforeEach, describe, expect, it } from 'vitest'
import { stashAnswers, takeStashedAnswers } from './stashed-answers'

const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  Object.assign(globalThis, { sessionStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value), removeItem: (key: string) => void store.delete(key) } })
})

describe('stashed answers', () => {
  it("come back once for their page, and for no other", () => {
    stashAnswers('/new-app', '/children/0', { name: 'Shop', start: 'blank' })
    expect(takeStashedAnswers('/other', '/children/0')).toBeUndefined()
    expect(takeStashedAnswers('/new-app', '/children/0')).toEqual({ name: 'Shop', start: 'blank' })
    expect(takeStashedAnswers('/new-app', '/children/0')).toBeUndefined()
  })

  it('come back to their own form of the page, not the first', () => {
    stashAnswers('/new-app', '/children/1', { name: 'Shop' })
    expect(takeStashedAnswers('/new-app', '/children/0')).toBeUndefined()
    expect(takeStashedAnswers('/new-app', '/children/1')).toEqual({ name: 'Shop' })
  })
})
