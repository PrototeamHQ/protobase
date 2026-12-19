// @vitest-environment jsdom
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

  it('draws the HTML in it as an HTML field does, dropping scripts', () => {
    const page = markdownPage('Before\n\n<details><summary>More</summary><b>bold</b> <a href="https://example.com">site</a></details>\n\n<script>alert(1)</script><img src="x" onerror="alert(1)">')
    expect(page).toContain('<b>bold</b> <a href="https://example.com" target="_blank" rel="noopener noreferrer nofollow">site</a>')
    expect(page).toContain('<img src="x">')
    expect(page).not.toMatch(/<script|onerror|alert/)
  })
})
