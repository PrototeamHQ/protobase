import { describe, expect, it } from 'vitest'
import { fillHref, linkTarget } from './link-target'

describe('fillHref', () => {
  it('fills fields from the record, percent-encoded', () => {
    expect(fillHref('https://maps.example/{{orderId}}?from={{city}}', { orderId: 42, city: 'Den Haag' })).toBe('https://maps.example/42?from=Den%20Haag')
  })

  it('leaves missing values empty and other braces alone', () => {
    expect(fillHref('https://pay.example/{{plan}}/{ nope }', { plan: null })).toBe('https://pay.example//{ nope }')
  })
})

describe('linkTarget', () => {
  it("opens the URL a field holds as it is, without encoding it, when it is an https: or http: URL", () => {
    expect(linkTarget('{{website}}', { website: 'https://www.homes.example/rent/a-b?ref=x&y=1' })).toBe('https://www.homes.example/rent/a-b?ref=x&y=1')
    expect(linkTarget('{{website}}', { website: 'http://homes.example/' })).toBe('http://homes.example/')
  })

  it('has no target for a field that holds no web URL', () => {
    expect(['', null, undefined, 42, 'homes.example/rent', '/rent/1', 'javascript:alert(1)', 'mailto:a@homes.example', 'data:text/html,x'].map((website) => linkTarget('{{website}}', { website }))).toEqual(
      Array(9).fill(undefined),
    )
    expect(linkTarget('{{website}}')).toBeUndefined()
  })

  it('fills any other href, percent-encoded', () => {
    expect(linkTarget('https://maps.example/{{city}}', { city: 'Den Haag' })).toBe('https://maps.example/Den%20Haag')
  })
})
