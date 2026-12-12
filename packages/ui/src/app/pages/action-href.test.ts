import { afterEach, describe, expect, it, vi } from 'vitest'
import { openLink } from './action-href'

describe('openLink', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('opens a web page in a new tab without the opener or the referrer, and anything else in place', () => {
    const window = { open: vi.fn(), location: { assign: vi.fn() } }
    vi.stubGlobal('window', window)
    openLink('https://homes.example/rent/1')
    openLink('mailto:a@homes.example')
    openLink(undefined)
    expect(window.open).toHaveBeenCalledExactlyOnceWith('https://homes.example/rent/1', '_blank', 'noopener,noreferrer')
    expect(window.location.assign).toHaveBeenCalledExactlyOnceWith('mailto:a@homes.example')
  })
})
