import { beforeEach, describe, expect, it } from 'vitest'
import { stashAnswers, takeStashedAnswers } from './stashed-answers'

const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  Object.assign(globalThis, { sessionStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value), removeItem: (key: string) => void store.delete(key) } })
})

describe('stashed answers', () => {
  it("come back once for their page, and for no other", () => {
    stashAnswers('/new-app', { name: 'Shop', start: 'blank' })
    expect(takeStashedAnswers('/other')).toBeUndefined()
    expect(takeStashedAnswers('/new-app')).toEqual({ name: 'Shop', start: 'blank' })
    expect(takeStashedAnswers('/new-app')).toBeUndefined()
  })
})
