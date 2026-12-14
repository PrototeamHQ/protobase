import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { FieldModel } from '@protobase/schema'
import { FieldEditor } from './field-editor'

const signature: FieldModel = { name: 'signature', column: 'signature', type: 'text', nullable: true, readOnly: false, filterable: false, sortable: false, aliases: [] }

describe('an HTML field on a form', () => {
  it('edits its source as typed in a box with the Write and Preview switch', () => {
    const html = renderToStaticMarkup(<FieldEditor field={signature} hints={{ html: true, label: 'Signature' }} value="<b>Ann</b>" stored="<b>Ann</b>" onChange={() => {}} />)
    expect(html).toContain('Write')
    expect(html).toContain('Preview')
    expect(html).toMatch(/<textarea[^>]*>&lt;b&gt;Ann&lt;\/b&gt;<\/textarea>/)
  })
})
