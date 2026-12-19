import { describe, expect, it } from 'vitest'
import { markdownPage } from './markdown-page'

describe('markdownPage', () => {
  it('renders Markdown as a whole page, as a Markdown field does, keeping relative images for the frame to resolve', () => {
    const page = markdownPage('# Notes\n\nOne\ntwo\n\n![Chart](shots/a.png)')
    expect(page).toMatch(/^<!doctype html><html><head><meta charset="utf-8"><style>/)
    expect(page).toContain('<h1>Notes</h1>')
    expect(page).toContain('<p>One<br>two</p>')
    expect(page).toContain('<img src="shots/a.png" alt="Chart" loading="lazy">')
  })

  it('shows raw HTML as text', () => {
    expect(markdownPage('<script>alert(1)</script>')).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
  })
})
