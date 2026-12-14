// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import type { FieldModel } from '@protobase/schema'
import { Html } from '../../html/html'
import { ShownValue } from './field-value'

const signature: FieldModel = { name: 'signature', column: 'signature', type: 'text', nullable: true, readOnly: false, filterable: false, sortable: false, aliases: [] }

describe('an HTML field on the record page and a page field block', () => {
  beforeAll(async () => {
    await Html.preload()
  })

  it('shows its value sanitised', () => {
    const html = renderToStaticMarkup(<ShownValue field={signature} value={'<b>Ann</b><img src="x" onerror="alert(1)">'} hints={{ html: true }} />)
    expect(html).toContain('<b>Ann</b><img src="x">')
    expect(html).not.toContain('onerror')
  })

  it('shows plain text with its line breaks', () => {
    expect(renderToStaticMarkup(<ShownValue field={signature} value={'Ann\nSales'} hints={{ html: true }} />)).toBe('<div class="whitespace-pre-line break-words">Ann\nSales</div>')
  })

  it('shows tags as text without the hint', () => {
    expect(renderToStaticMarkup(<ShownValue field={signature} value="<b>Ann</b>" hints={{}} />)).toContain('&lt;b&gt;Ann&lt;/b&gt;')
  })
})
