import { describe, expect, it } from 'vitest'
import { currentSecret } from './current-secret'

describe('currentSecret', () => {
  it('answers the secret alone, or the version the secrets sign with', () => {
    expect(currentSecret('only')).toBe('only')
    expect(currentSecret({ keys: new Map([[2, 'newest'], [1, 'older']]), currentVersion: 2 })).toBe('newest')
  })

  it('fails on a current version the secrets lack', () => {
    expect(() => currentSecret({ keys: new Map([[1, 'older']]), currentVersion: 2 })).toThrow('no version 2')
  })
})
