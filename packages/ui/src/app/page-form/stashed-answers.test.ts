import { beforeEach, describe, expect, it } from 'vitest'
import { formPlace, stashAnswers, takeStashedAnswers } from './stashed-answers'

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

  it("are no other form's, record's or person's to take", () => {
    const mine = formPlace({ at: '', form: 'add-note', record: '7', user: 'ann' })
    stashAnswers('/tickets/7', mine, { note: 'Typed' })
    for (const other of [formPlace({ at: '', form: 'add-link', record: '7', user: 'ann' }), formPlace({ at: '', form: 'add-note', record: '8', user: 'ann' }), formPlace({ at: '', form: 'add-note', record: '7', user: 'bo' }), formPlace({ at: '', section: '1', form: 'add-note', record: '7', user: 'ann' })]) expect(takeStashedAnswers('/tickets/7', other)).toBeUndefined()
    expect(takeStashedAnswers('/tickets/7', mine)).toEqual({ note: 'Typed' })
  })
})

