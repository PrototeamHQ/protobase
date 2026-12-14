import { describe, expect, it } from 'vitest'
import { readQuery } from './read-query'

const queryOf = (search: string) => readQuery(new Request(`http://localhost/${search}`))

describe('readQuery', () => {
  it('answers a parameter given once as a string, and one given more than once as the list of its values', () => {
    expect(queryOf('?page=2&tag=a&q=&tag=b')).toEqual({ page: '2', tag: ['a', 'b'], q: '' })
  })

  it('answers nothing for a URL with no query', () => {
    expect(queryOf('')).toEqual({})
  })
})
