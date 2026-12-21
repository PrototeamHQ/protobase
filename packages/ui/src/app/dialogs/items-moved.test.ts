import { describe, expect, it } from 'vitest'
import { placesBefore } from './items-moved'

describe('placesBefore', () => {
  it('keeps each item that stands where it stood, those after them new', () => {
    expect(placesBefore(['a', 'b'], ['a', 'b', 'c'])).toEqual([0, 1, undefined])
  })

  it('follows an item to its new place, and gives the place of one that left to nobody', () => {
    expect(placesBefore(['a', 'b', 'c'], ['b', 'c'])).toEqual([1, 2])
    expect(placesBefore(['a', 'b'], ['x', 'a'])).toEqual([undefined, 0])
  })

  it('takes each place once where two items read the same', () => {
    expect(placesBefore(['a', 'a'], ['b', 'a', 'a'])).toEqual([undefined, 1, 0])
  })
})
