import { describe, expect, it } from 'vitest'
import { frameHref } from './frame-href'

describe("a frame link's address", () => {
  it("is the browser's whole form of it, or none for one the browser cannot read", () => {
    expect(frameHref('/tickets/7', 'https://app.example/tickets')).toBe('https://app.example/tickets/7')
    expect(frameHref('https://example.com/a b', 'https://app.example/')).toBe('https://example.com/a%20b')
    expect(frameHref('https://exa mple.com', 'https://app.example/')).toBeUndefined()
  })
})
