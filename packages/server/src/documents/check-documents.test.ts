import { describe, expect, it } from 'vitest'
import { checkDocuments } from './check-documents'
import type { DocumentRenderer } from './document-renderer'
import { invoiceDocument, models, node } from './test-models'

const renderer: DocumentRenderer = { root: 'Document', type: 'application/pdf', extension: 'pdf', render: async () => new Uint8Array() }

describe('checkDocuments', () => {
  it('serves each document by resource and name, drawn by the renderer of its root, with its read plan', () => {
    const lines = node('ReferenceManyField', { reference: 'invoice_lines', target: 'invoiceId', sort: ['id'] }, node('RecordsIterator', {}, node('TextField', { source: 'description' })))
    const registry = checkDocuments([invoiceDocument('pdf', [lines])], models, [renderer])
    const served = registry.get('invoices')!.get('pdf')!
    expect(served.renderer).toBe(renderer)
    expect(served.plan.reads.map((read) => read.resource)).toEqual(['invoice_lines'])
  })

  it('names every problem of every document at once', () => {
    const documents = [
      invoiceDocument('pdf', [node('TextField', { source: 'total' })]),
      invoiceDocument('invoice_lines'),
      invoiceDocument('copy', [], { stored: 'notes' }),
      { ...invoiceDocument('quote'), resource: 'quotes' },
      invoiceDocument('pdf'),
    ]
    expect(() => checkDocuments(documents, models, [renderer])).toThrow(
      [
        'The documents are not valid:',
        '  - Document "pdf" of invoices: <Document resource="invoices"> › <TextField source="total">: "total" is no field of invoices (@root)',
        '  - Document "invoice_lines" of invoices: its name is the name of a resource, whose list invoices/<key>/invoice_lines already is; name it otherwise',
        '  - Document "copy" of invoices: "stored" names notes, which is no file field of invoices',
        '  - Document "quote" of quotes: its <Document resource="quotes"> names no resource',
        '  - Document "pdf" of invoices: invoices has two documents of this name',
      ].join('\n'),
    )
  })

  it('refuses a filename that reads a field the resource does not have', () => {
    const named = (filename: string) => ({ ...invoiceDocument('pdf', [], { filename }), tree: node('Document', { resource: 'invoices', filename }) })
    expect(() => checkDocuments([named('{{typo}}.pdf')], models, [renderer])).toThrow('filename: "typo" is no field of invoices (@root)')
    expect(checkDocuments([named('{{number}}.pdf')], models, [renderer]).get('invoices')!.has('pdf')).toBe(true)
  })

  it('refuses a resource named as a property every object has, when the app has none', () => {
    expect(() => checkDocuments([{ ...invoiceDocument('pdf'), resource: 'constructor' }], models, [renderer])).toThrow('names no resource')
  })

  it('takes a document named as a property every object has', () => {
    expect(checkDocuments([invoiceDocument('constructor')], models, [renderer]).get('invoices')!.has('constructor')).toBe(true)
  })

  it('refuses a document no renderer draws, and a renderer that is none', () => {
    expect(() => checkDocuments([invoiceDocument('pdf')], models, [])).toThrow(`no renderer draws <Document>; list the package that does in documents.renderers, such as '@protobase/documents/server'`)
    expect(() => checkDocuments([], models, [{ root: 'Document' }])).toThrow('its default export must be { root, type, extension, render }')
    expect(() => checkDocuments([], models, [renderer, renderer])).toThrow('Two packages of documents.renderers draw <Document>; list one')
  })
})
