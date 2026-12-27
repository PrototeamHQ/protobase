import { describe, expect, it } from 'vitest'
import { deviceRole } from './device-standing'

describe('the role of a provider device at MCP', () => {
  it('uses the saved role regardless of the order of roles held', () => {
    expect(deviceRole(['editor', 'reader'], 'reader')).toBe('reader')
    expect(deviceRole(['reader'], 'reader')).toBe('reader')
  })

  it('never completes an abandoned choice, even if only one role remains', () => {
    const required = expect.objectContaining({ status: 403, slug: 'device-role-required' })
    expect(() => deviceRole(['editor', 'reader'], null)).toThrow(required)
    expect(() => deviceRole(['editor'], null)).toThrow(required)
  })

  it('refuses a lost role or an account without any role', () => {
    const revoked = expect.objectContaining({ status: 401, slug: 'unauthenticated' })
    expect(() => deviceRole(['editor'], 'reader')).toThrow(revoked)
    expect(() => deviceRole([], 'reader')).toThrow(revoked)
    expect(() => deviceRole([], null)).toThrow(revoked)
  })
})
