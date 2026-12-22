import { describe, expect, it } from 'vitest'
import { answeredUrl } from './link-via'

describe('answeredUrl', () => {
  it("takes an https URL or a path of the app's origin from the answer", () => {
    expect(answeredUrl({ url: 'https://shop.example/signed-in?t=1' })).toBe('https://shop.example/signed-in?t=1')
    expect(answeredUrl({ url: '/apps/2/opened' })).toBe('/apps/2/opened')
  })

  it('takes nothing else, so the link goes where it leads', () => {
    expect(answeredUrl({ url: 'javascript:alert(1)' })).toBeUndefined()
    expect(answeredUrl({ url: 'http://shop.example' })).toBeUndefined()
    expect(answeredUrl({ url: '//evil.example' })).toBeUndefined()
    expect(answeredUrl({ ok: true })).toBeUndefined()
    expect(answeredUrl(null)).toBeUndefined()
  })
})
