import { describe, expect, it } from 'vitest'
import { parseAddresses } from './parse-addresses'

describe('parseAddresses', () => {
  it('splits at commas, semicolons, spaces and new lines', () => {
    expect(parseAddresses('ana@example.com, bo@example.com;kim@example.com\nlou@example.com\t jan@example.com')).toEqual(['ana@example.com', 'bo@example.com', 'kim@example.com', 'lou@example.com', 'jan@example.com'])
  })

  it('keeps each address once, the first as typed', () => {
    expect(parseAddresses('Ana@example.com ana@example.com bo@example.com Ana@Example.com')).toEqual(['Ana@example.com', 'bo@example.com'])
  })

  it('finds none in blank text', () => {
    expect(parseAddresses(' ,\n ; ')).toEqual([])
  })

  it('keeps what is not an address, for the server to refuse', () => {
    expect(parseAddresses('ana@example.com not-an-address')).toEqual(['ana@example.com', 'not-an-address'])
  })
})
