import { describe, expect, it } from 'vitest'
import { maxCommandUsers, usersInGroups } from './command-users'

describe('usersInGroups', () => {
  it('splits people into lists of at most maxCommandUsers, in order', () => {
    const people = Array.from({ length: maxCommandUsers * 2 + 1 }, (_, index) => `u${index}`)
    const groups = usersInGroups(people)
    expect(groups.map((group) => group.length)).toEqual([maxCommandUsers, maxCommandUsers, 1])
    expect(groups.flat()).toEqual(people)
  })

  it('makes no list for no one', () => {
    expect(usersInGroups([])).toEqual([])
  })
})
