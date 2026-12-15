import { describe, expect, it } from 'vitest'
import { distinctAddresses } from './invite-many-endpoint'

describe('distinctAddresses', () => {
  it('trims and lower-cases each address, keeps it once in its order, and drops empty ones', () => {
    expect(distinctAddresses([' Ana@Example.com', 'bo@example.com', 'ana@example.com ', '', '  '])).toEqual(['ana@example.com', 'bo@example.com'])
  })
})
