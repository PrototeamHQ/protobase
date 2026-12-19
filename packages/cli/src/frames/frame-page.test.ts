import { describe, expect, it } from 'vitest'
import { framePage } from './frame-page'

describe('framePage', () => {
  it('holds the script and styles inline, so the page loads nothing', () => {
    const page = framePage('SpendMap', { script: 'document.body.append("</script>")', styles: 'body { margin: 0 }' })
    expect(page).toContain('<style>body { margin: 0 }</style>')
    expect(page).toContain('<script type="module">document.body.append("<\\/script>")</script>')
    expect(page).not.toMatch(/src=|href=/)
  })

  it('leaves out an empty stylesheet', () => {
    expect(framePage('SpendMap', { script: '', styles: '' })).not.toContain('<style>')
  })
})
