import { describe, expect, it } from 'vitest'
import { placeholderSecretWarning, weakSecretReason } from './placeholder-secret'

describe('placeholderSecretWarning', () => {
  it('warns about the placeholder of .env.example', () => {
    expect(placeholderSecretWarning({ PROTOBASE_SECRET: 'change-me-generate-with-openssl-rand-base64-32' })).toContain('openssl rand -base64 32')
    expect(placeholderSecretWarning({ PROTOBASE_SECRET: 'CHANGEME' })).toBeDefined()
  })

  it('says nothing of a secret of the project, or none', () => {
    expect(placeholderSecretWarning({ PROTOBASE_SECRET: 'q3W8m0rT1y9c5xV2bN7kL4hJ6gF0dS8a' })).toBeUndefined()
    expect(placeholderSecretWarning({})).toBeUndefined()
  })
})

describe('weakSecretReason', () => {
  it('refuses placeholders even when they are at least 32 bytes long', () => {
    expect(weakSecretReason('change-me-generate-with-openssl-rand-base64-32')).toContain('placeholder')
    expect(weakSecretReason('CHANGEME-012345678901234567890123456789')).toContain('placeholder')
  })

  it('refuses secrets shorter than 32 bytes', () => {
    expect(weakSecretReason('')).toContain('at least 32 bytes')
    expect(weakSecretReason('   ')).toContain('at least 32 bytes')
    expect(weakSecretReason('a'.repeat(31))).toContain('at least 32 bytes')
  })

  it('accepts a non-placeholder secret of at least 32 bytes', () => {
    expect(weakSecretReason('q3W8m0rT1y9c5xV2bN7kL4hJ6gF0dS8a')).toBeUndefined()
  })
})
