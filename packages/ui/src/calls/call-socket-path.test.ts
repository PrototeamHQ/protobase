import { describe, expect, it } from 'vitest'
import { callSocketSystemPath } from './call-socket-path'

describe('callSocketSystemPath', () => {
  it("is the system path on socketOrigin, whatever host the page's own system path names", () => {
    expect(callSocketSystemPath('pbws://chat.example.com/api', 'https://chat.example.com')).toBe('https://chat.example.com/api')
    expect(callSocketSystemPath('https://chat.example.com.pbws.invalid/api', 'https://chat.example.com')).toBe('https://chat.example.com/api')
    expect(callSocketSystemPath('/api', 'https://chat.example.com')).toBe('https://chat.example.com/api')
  })

  it('is the system path itself without socketOrigin', () => {
    expect(callSocketSystemPath('https://chat.example.com/api')).toBe('https://chat.example.com/api')
    expect(callSocketSystemPath('/api')).toBe('/api')
  })
})
