// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { HtmlContent } from './html-content'

describe('HtmlContent', () => {
  it('shows HTML sanitised', () => {
    const html = renderToStaticMarkup(<HtmlContent source={'<p onclick="alert(1)"><b>Ann</b><br><a href="javascript:alert(1)">Site</a></p><script>alert(1)</script>'} />)
    expect(html).toContain('<p><b>Ann</b><br><a>Site</a></p></div>')
    expect(html).not.toContain('script')
    expect(html).not.toContain('whitespace-pre-line')
  })

  it('shows plain text as written, line breaks and angle brackets kept', () => {
    expect(renderToStaticMarkup(<HtmlContent source={'Ann Smith\nAnn <ann@example.com>'} />)).toBe('<div class="whitespace-pre-line break-words">Ann Smith\nAnn &lt;ann@example.com&gt;</div>')
  })
})
