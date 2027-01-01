import { describe, expect, it } from 'vitest'
import { barTitle } from './bar-title'

const phone = { desktop: false, logoLeads: false }

describe('barTitle', () => {
  it("is the current page's crumb on a phone", () => {
    expect(barTitle(['Sales', { label: 'Orders', href: '/orders' }], phone)).toBe('Orders')
    expect(barTitle(['Orders'], phone)).toBe('Orders')
  })

  it('is none on a desktop, and where the logo leads the bar', () => {
    expect(barTitle(['Orders'], { ...phone, desktop: true })).toBeUndefined()
    expect(barTitle(['Orders'], { ...phone, logoLeads: true })).toBeUndefined()
  })

  it('is none when the trail ends above the page, loads or is empty', () => {
    expect(barTitle([{ label: 'Orders', href: '/orders', above: true }], phone)).toBeUndefined()
    expect(barTitle([{ label: 'Loading', loading: true }], phone)).toBeUndefined()
    expect(barTitle([], phone)).toBeUndefined()
  })
})
