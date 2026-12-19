import { describe, expect, it } from 'vitest'
import { frameCsp, withCsp } from './frame-csp'

describe('frameCsp', () => {
  it('runs only the scripts it names and connects to nothing without sockets', () => {
    expect(frameCsp({ scripts: ['abc='], sockets: [] })).toBe(
      "default-src 'none'; script-src 'sha256-abc='; style-src 'unsafe-inline' data:; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'",
    )
    expect(frameCsp({ scripts: [], sockets: ['wss://app.test/api/functions/console'] })).toContain("script-src 'none'")
    expect(frameCsp({ scripts: [], sockets: ['wss://app.test/api/functions/console'] })).toContain('connect-src wss://app.test/api/functions/console;')
  })
})

describe('withCsp', () => {
  it('puts the policy first in the head, before the page\'s scripts', () => {
    expect(withCsp('<!doctype html><html><head lang="en"><script>1</script></head></html>', "default-src 'none'")).toBe(
      `<!doctype html><html><head lang="en"><meta http-equiv="Content-Security-Policy" content="default-src 'none'"><script>1</script></head></html>`,
    )
  })

  it('refuses a page without a head', () => {
    expect(() => withCsp('<script>1</script>', "default-src 'none'")).toThrow('has no <head>')
  })
})
