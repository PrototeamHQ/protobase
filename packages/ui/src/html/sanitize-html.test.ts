// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { markdownHtml } from '../markdown/markdown-html'
import { sanitizeHtml, sanitizeMarkdownHtml } from './sanitize-html'

describe('sanitizeHtml', () => {
  it('keeps formatting, lists, tables, images and line breaks', () => {
    const html = '<p><b>Ann</b> <i>Smith</i><br><u>Sales</u> <font color="#333" face="Arial" size="2">Ltd</font></p><ul><li>One</li></ul><table border="0" cellpadding="2"><tr><td colspan="2" valign="top">Cell</td></tr></table><img src="https://example.com/logo.png" alt="Logo" width="80">'
    expect(sanitizeHtml(html)).toBe(html.replace('<table border="0" cellpadding="2"><tr>', '<table border="0" cellpadding="2"><tbody><tr>').replace('</tr></table>', '</tr></tbody></table>'))
  })

  it('keeps sections that open and close, and whether they start open', () => {
    const html = '<details open=""><summary>Checks</summary><p>All green</p></details><details><summary>Logs</summary>Quiet</details>'
    expect(sanitizeHtml(html)).toBe(html)
    expect(sanitizeHtml('<details ontoggle="alert(1)"><summary onclick="alert(1)">Open</summary>x</details>')).toBe('<details><summary>Open</summary>x</details>')
  })

  it('opens a link in a new tab without handing it the page, whatever target it had', () => {
    expect(sanitizeHtml('<a href="https://example.com" title="Site" target="_self" rel="opener">Site</a>')).toBe('<a href="https://example.com" title="Site" target="_blank" rel="noopener noreferrer nofollow">Site</a>')
    expect(sanitizeHtml('<a>No address</a>')).toBe('<a>No address</a>')
  })

  it('keeps http(s), mailto, tel and relative addresses', () => {
    for (const href of ['http://example.com', 'https://example.com/a?b=1', 'mailto:ann@example.com', 'tel:+31201234567', '/records/1', 'page.html', '#top']) {
      expect(sanitizeHtml(`<a href="${href}">x</a>`)).toContain(`href="${href}"`)
    }
  })

  it('drops script, data and other addresses, however they are written', () => {
    for (const href of ['javascript:alert(1)', 'JavaScript:alert(1)', ' javascript:alert(1)', 'java\tscript:alert(1)', 'jav&#x09;ascript:alert(1)', 'vbscript:msgbox(1)', 'data:text/html,<script>alert(1)</script>', 'ftp://example.com']) {
      expect(sanitizeHtml(`<a href="${href}">x</a>`)).toBe('<a>x</a>')
    }
    expect(sanitizeHtml('<img src="javascript:alert(1)" alt="a">')).toBe('<img alt="a">')
    expect(sanitizeHtml('<img src="data:image/png;base64,iVBORw0KGgo=" alt="a">')).toBe('<img alt="a">')
    expect(sanitizeHtml('<img src=" DATA:image/svg+xml,<svg onload=alert(1)>" alt="a">')).toBe('<img alt="a">')
  })

  it('drops scripts and styles with what they hold', () => {
    expect(sanitizeHtml('<p>Hi</p><script>alert(1)</script><style>body{display:none}</style>')).toBe('<p>Hi</p>')
    expect(sanitizeHtml('<html><head><title>Mail</title><style>p{color:red}</style></head><body><p>Body</p></body></html>')).toBe('<p>Body</p>')
  })

  it('drops event handlers', () => {
    expect(sanitizeHtml('<img src="https://example.com/x.png" onerror="alert(1)">')).toBe('<img src="https://example.com/x.png">')
    expect(sanitizeHtml('<p onclick="alert(1)" onmouseover="alert(2)">Hi</p>')).toBe('<p>Hi</p>')
    expect(sanitizeHtml('<svg onload="alert(1)"><circle></circle></svg>Hi')).toBe('Hi')
  })

  it('drops frames, forms, embeds and other elements outside the allowlist, keeping their text', () => {
    expect(sanitizeHtml('<iframe src="https://example.com"></iframe><object data="x.swf"></object><embed src="x.swf">Hi')).toBe('Hi')
    expect(sanitizeHtml('<form action="https://example.com"><input name="password"><button>Send</button></form>')).toBe('Send')
    expect(sanitizeHtml('<base href="https://example.com/"><meta http-equiv="refresh" content="0"><link rel="stylesheet" href="x.css">Hi')).toBe('Hi')
    expect(sanitizeHtml('<section><article>Text</article></section>')).toBe('Text')
  })

  it('drops attributes outside the allowlist, such as classes, ids and data', () => {
    expect(sanitizeHtml('<p class="fixed inset-0" id="x" name="y" data-x="1" aria-label="z">Hi</p>')).toBe('<p>Hi</p>')
  })

  it('keeps only the allowed style properties with plain values', () => {
    expect(sanitizeHtml('<span style="color: #333; position: fixed; background: url(x.png)">Hi</span>')).toBe('<span style="color: #333">Hi</span>')
    expect(sanitizeHtml('<span style="position: fixed">Hi</span>')).toBe('<span>Hi</span>')
  })
})

describe('sanitizeMarkdownHtml', () => {
  it('keeps the HTML written in markdown as an HTML field does, with markdown\'s task boxes and list numbers', () => {
    const source = 'Intro <b>bold</b>\n\n3. three\n4. four\n\n- [x] done\n\n<table><tr><td style="color: red">Cell</td></tr></table>\n\n<a href="https://example.com" target="_self">Site</a> <img src="https://example.com/a.png" alt="A">'
    const html = sanitizeMarkdownHtml(markdownHtml(source))
    expect(html).toContain('<p>Intro <b>bold</b></p>')
    expect(html).toContain('<ol start="3">')
    expect(html).toContain('<li><input checked="" type="checkbox" disabled=""> done</li>')
    expect(html).toContain('<td style="color: red">Cell</td>')
    expect(html).toContain('<a href="https://example.com" target="_blank" rel="noopener noreferrer nofollow">Site</a>')
    expect(html).toContain('<img src="https://example.com/a.png" alt="A">')
  })

  it('keeps the sections that open and close written in markdown', () => {
    expect(sanitizeMarkdownHtml(markdownHtml('<details>\n<summary>Checks</summary>\n\nAll **green**\n\n</details>'))).toBe('<details>\n<summary>Checks</summary><p>All <strong>green</strong></p>\n</details>')
  })

  it('drops scripts, handlers, script addresses and inputs to fill in', () => {
    const html = sanitizeMarkdownHtml(markdownHtml('<script>alert(1)</script>\n\nHi <img src=x onerror="alert(1)"> <a href="javascript:alert(1)">x</a> <input type="text" value="a"> <iframe src="https://example.com"></iframe>'))
    expect(html).not.toMatch(/script|onerror|iframe|value=/)
    expect(html).toContain('<input type="checkbox" disabled="">')
  })

  it('inside a link keeps the text of the links and drops the images written in HTML', () => {
    expect(sanitizeMarkdownHtml(markdownHtml('See <a href="https://example.com">the site</a> <img src="https://example.com/a.png">', { inLink: true }), { inLink: true })).toBe('<p>See the site </p>\n')
  })
})
