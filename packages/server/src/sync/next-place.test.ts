import { describe, expect, it } from 'vitest'
import { nextPlace, type Place } from './next-place'

const lists = { path: 'contacts', key: { from: 'id', into: 'external_id' }, bySkip: true }
const start: Place = { cursor: null, last: null, skip: 0, repeats: 0 }
const rowsOf = (...ids: number[]) => ids.map((id) => ({ id }))

describe('a list that pages by a number of rows to skip', () => {
  it('goes on past a page that ends as the one before, as rows came in before it', () => {
    const first = nextPlace(lists, start, {}, rowsOf(1, 2))
    expect(first).toEqual({ more: true, place: { cursor: null, last: { id: 2 }, skip: 1, repeats: 0 } })
    // 4 came in first, so the second row is now 1.
    const second = nextPlace(lists, first.place, {}, rowsOf(1, 2))
    expect(second).toEqual({ more: true, place: { cursor: null, last: { id: 2 }, skip: 2, repeats: 1 } })
    expect(nextPlace(lists, second.place, {}, rowsOf(2, 3))).toEqual({ more: true, place: { cursor: null, last: { id: 3 }, skip: 3, repeats: 0 } })
  })

  it('stops at a source that gives the same page whatever number it gets', () => {
    let { place } = nextPlace(lists, start, {}, rowsOf(1, 2))
    for (let n = 0; n < 5; n++) place = nextPlace(lists, place, {}, rowsOf(1, 2)).place
    expect(() => nextPlace(lists, place, {}, rowsOf(1, 2))).toThrow('contacts gave the same page twice')
  })
})

describe('a list that pages by a cursor', () => {
  const byCursor = { path: 'contacts', key: { from: 'id', into: 'external_id' }, cursor: 'next' }

  it.each([[{}], [{ next: null }], [{ next: '' }]])('ends at a page that gives none: %j', (body) => {
    expect(nextPlace(byCursor, start, body, rowsOf(1, 2))).toEqual({ more: false, place: { cursor: null, last: { id: 2 }, skip: 0, repeats: 0 } })
  })

  it('goes on from a number as from a text, and stops at one that gives the same page again', () => {
    const { more, place } = nextPlace(byCursor, start, { next: 100 }, rowsOf(1, 2))
    expect({ more, place }).toEqual({ more: true, place: { cursor: '100', last: { id: 2 }, skip: 0, repeats: 0 } })
    expect(() => nextPlace(byCursor, place, { next: 100 }, rowsOf(1, 2))).toThrow('contacts gave the same page twice')
  })

  it('goes on or ends as `more` says, whatever the cursor', () => {
    const bySaying = { ...byCursor, more: 'has_more' }
    expect(nextPlace(bySaying, start, { next: 'b', has_more: true }, rowsOf(1)).more).toBe(true)
    expect(nextPlace(bySaying, start, { next: 'b', has_more: false }, rowsOf(1)).more).toBe(false)
  })

  it('is refused when what it gives is no cursor', () => {
    expect(() => nextPlace(byCursor, start, { next: { after: 'b' } }, rowsOf(1))).toThrow('The answer of contacts has a cursor at "next" that is neither text nor a number')
  })
})
