import { describe, expect, it } from 'vitest'
import { builtInViewers } from './built-in-viewers'
import { viewedDocument } from './viewed-document'

const documents = [
  { name: 'pdf', type: 'application/pdf', extension: 'pdf', filename: '{{file_name}}' },
  { name: 'reminder', type: 'application/pdf', extension: 'pdf', filename: '{{this.number}} {{customer.name}}.pdf' },
  { name: 'quote', type: 'application/x-unviewed', extension: 'bin' },
]
// The admin app's own viewer of PDF files
const pdfViewer = builtInViewers['application/pdf']

describe('viewedDocument', () => {
  it("opens the record's document, named from the record, in the admin app's viewer for its type", () => {
    expect(viewedDocument(documents, { file_name: 'INV-7.pdf' }, 'pdf')).toEqual({ name: 'pdf', filename: 'INV-7.pdf', type: 'application/pdf', viewer: pdfViewer })
  })

  it('reads a path in the file name as the server does', () => {
    expect(viewedDocument(documents, { number: 'INV-7', customer: { name: 'Acme' } }, 'reminder')!.filename).toBe('INV-7 Acme.pdf')
  })

  it('names the file as the server does when the record gives it no name, and has no viewer for a type the app cannot show', () => {
    expect(viewedDocument(documents, { file_name: null }, 'pdf')!.filename).toBe('pdf.pdf')
    const quote = viewedDocument(documents, {}, 'quote')!
    expect(quote.filename).toBe('quote.bin')
    expect(quote.viewer).toBeUndefined()
  })

  it('gives nothing for a document the resource does not have', () => {
    expect(viewedDocument(documents, {}, 'receipt')).toBeUndefined()
  })
})
