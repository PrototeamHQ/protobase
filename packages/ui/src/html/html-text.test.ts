// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { hasTag, htmlExcerpt } from './html-text'

describe('hasTag', () => {
  it('takes a value with a tag, a comment or a doctype as HTML', () => {
    expect(hasTag('<b>Ann</b>')).toBe(true)
    expect(hasTag('Ann<br>Sales')).toBe(true)
    expect(hasTag('<!-- note -->Ann')).toBe(true)
    expect(hasTag('<!DOCTYPE html>Ann')).toBe(true)
    expect(hasTag('<a href="https://example.com">Site</a>')).toBe(true)
    expect(hasTag('Line<br/>next')).toBe(true)
  })

  it('takes a value without one as plain text, angle brackets and all', () => {
    expect(hasTag('Ann Smith\nSales')).toBe(false)
    expect(hasTag('1 < 2 and 3 > 2')).toBe(false)
    expect(hasTag('Ann <ann@example.com>')).toBe(false)
    expect(hasTag('See <https://example.com>')).toBe(false)
  })

  it('takes a tag, a comment or a doctype that never closes as plain text', () => {
    expect(hasTag('Ann <b')).toBe(false)
    expect(hasTag('1 > 0 <a href="x"')).toBe(false)
    expect(hasTag('<!-- note')).toBe(false)
    expect(hasTag('<!-->')).toBe(false)
    expect(hasTag('<!doctype html')).toBe(false)
  })

  it('reads a long value of unclosed openings in time that grows with its length alone', () => {
    const started = performance.now()
    for (const opening of ['<a ', '<!--', '<!doctype ', '<a']) expect(hasTag(opening.repeat(200_000))).toBe(false)
    expect(performance.now() - started).toBeLessThan(1000)
  })
})

describe('htmlExcerpt', () => {
  it('reads HTML as its text on one line, a space where a line ends', () => {
    expect(htmlExcerpt('<p><b>Ann</b> Smith<br>Sales</p><table><tr><td>Tel</td><td>+31 20</td></tr></table>')).toBe('Ann Smith Sales Tel +31 20')
  })

  it('leaves out what scripts, styles and the head hold, and reads entities as their characters', () => {
    expect(htmlExcerpt('<html><head><title>Mail</title><style>p{color:red}</style></head><body><p>Fish &amp; chips</p><script>alert(1)</script></body></html>')).toBe('Fish & chips')
  })

  it('joins the lines of plain text as written, entities and all', () => {
    expect(htmlExcerpt('Ann Smith\n  Sales &amp; support\n')).toBe('Ann Smith Sales &amp; support')
  })

  it('stops at 200 characters', () => {
    const excerpt = htmlExcerpt(`<p>${'word '.repeat(60)}</p>`)
    expect(excerpt).toHaveLength(200)
    expect(excerpt.endsWith('…')).toBe(true)
  })
})
