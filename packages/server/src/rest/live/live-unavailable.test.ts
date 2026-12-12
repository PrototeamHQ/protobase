import { describe, expect, it } from 'vitest'
import { headerJson } from './live-unavailable'

describe('headerJson', () => {
  it('escapes every character past ASCII, and parses back to the same value', () => {
    const shape = { key: ['id'], columns: { id: 'int8', 'título': 'text', '名前': 'text' } }
    const value = headerJson(shape)
    expect(value).toBe('{"key":["id"],"columns":{"id":"int8","t\\u00edtulo":"text","\\u540d\\u524d":"text"}}')
    expect(JSON.parse(value)).toEqual(shape)
  })
})
