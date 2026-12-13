import { view } from '@protobase/schema'
import { describe, expect, it } from 'vitest'
import { withOpenLinks } from './open-actions'
import { invoiceDocument, invoices, models } from './test-models'

const opening = (document: string) => view<typeof invoices>('invoices').actions((a) => [a.open('pdf', { label: 'Invoice PDF', icon: 'file', document }), a.remove('delete', { label: 'Delete' })]).toModel()

describe('withOpenLinks', () => {
  it("makes an open action a link to the record's own address with its document", () => {
    const [linked] = withOpenLinks([opening('pdf')], models, [invoiceDocument('pdf')])
    expect(linked!.actions).toEqual([
      { name: 'pdf', label: 'Invoice PDF', icon: 'file', bulk: false, run: { kind: 'link', to: { kind: 'record', resource: 'invoices', key: '{{id}}', document: 'pdf' } } },
      expect.objectContaining({ name: 'delete', run: { kind: 'delete' } }),
    ])
  })

  it('refuses a document the resource does not have', () => {
    expect(() => withOpenLinks([opening('quote')], models, [invoiceDocument('pdf')])).toThrow(`View "invoices", action "pdf": invoices has no document "quote"`)
  })
})
