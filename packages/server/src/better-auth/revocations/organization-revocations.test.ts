import { describe, expect, it } from 'vitest'
import { organizationRevoked } from './organization-revocations'
import { keptMarginSeconds } from './revocation-names'

const deletedAt = 1_785_000_000
const deleted = new Map([['acme', deletedAt]])

describe('organizationRevoked', () => {
  it('refuses a token naming a deleted organization, issued before it went or without an issue time', () => {
    expect(organizationRevoked(deleted, 'acme', deletedAt - 3600)).toBe(true)
    expect(organizationRevoked(deleted, 'acme', undefined)).toBe(true)
  })

  it('accepts a token naming another organization or none', () => {
    expect(organizationRevoked(deleted, 'globex', deletedAt - 3600)).toBe(false)
    expect(organizationRevoked(deleted, undefined, deletedAt - 3600)).toBe(false)
  })

  it('refuses one issued within the clock margin after the deletion, and accepts one issued later under the same id', () => {
    expect(organizationRevoked(deleted, 'acme', deletedAt + keptMarginSeconds - 1)).toBe(true)
    expect(organizationRevoked(deleted, 'acme', deletedAt + keptMarginSeconds)).toBe(false)
  })
})
