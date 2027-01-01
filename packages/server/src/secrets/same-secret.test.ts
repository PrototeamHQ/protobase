import { describe, expect, it } from 'vitest'
import { sameBytes, sameSecret } from './same-secret'

describe('sameSecret', () => {
  it('takes the secret alone, of any length and text', () => {
    expect(sameSecret('sécret', 'sécret')).toBe(true)
    for (const given of ['', 'sécre', 'sécret ', 'secret', 'secrét']) expect(sameSecret(given, 'sécret')).toBe(false)
  })

  it('takes nothing when either is missing', () => {
    expect(sameSecret(undefined, 'secret')).toBe(false)
    expect(sameSecret('secret', undefined)).toBe(false)
    expect(sameSecret(undefined, undefined)).toBe(false)
  })
})

it('sameBytes compares bytes, and refuses another length', () => {
  const bytes = new Uint8Array([1, 2, 3])
  expect(sameBytes(new Uint8Array([1, 2, 3]), bytes)).toBe(true)
  expect(sameBytes(new Uint8Array([1, 2, 4]), bytes)).toBe(false)
  expect(sameBytes(new Uint8Array([1, 2]), bytes)).toBe(false)
})
