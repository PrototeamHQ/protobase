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
