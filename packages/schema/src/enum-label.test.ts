import { describe, expect, it } from 'vitest'
import { enumLabel, enumWords } from './enum-label'

describe('an enum value as words', () => {
  it('takes its label, else its value capitalised with spaces for underscores', () => {
    expect(enumWords('active', { active: 'In use' })).toBe('In use')
    expect(enumWords('active')).toBe('Active')
    expect(enumWords('co_signer')).toBe('Co signer')
    expect(enumLabel('co_signer')).toBe('co_signer')
  })
})
