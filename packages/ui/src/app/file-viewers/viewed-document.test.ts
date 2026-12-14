import { describe, expect, it } from 'vitest'
import type { ProjectUi } from '../pages/project-ui'
import { viewedDocument } from './viewed-document'

const documents = [
  { name: 'pdf', type: 'application/pdf', extension: 'pdf', filename: '{{file_name}}' },
  { name: 'reminder', type: 'application/pdf', extension: 'pdf', filename: '{{this.number}} {{customer.name}}.pdf' },
  { name: 'quote', type: 'application/x-unviewed', extension: 'bin' },
]
// An app with a viewer of PDF files, as the PDF viewer plugin registers one
const pdfViewer = { component: () => null }
const ui = { fileViewers: { 'application/pdf': pdfViewer } } as unknown as ProjectUi

describe('viewedDocument', () => {
  it("opens the record's document, named from the record, in the app's viewer for its type", () => {
    expect(viewedDocument(ui, documents, { file_name: 'INV-7.pdf' }, 'pdf')).toEqual({ name: 'pdf', filename: 'INV-7.pdf', type: 'application/pdf', viewer: pdfViewer })
  })

  it('reads a path in the file name as the server does', () => {
    expect(viewedDocument(ui, documents, { number: 'INV-7', customer: { name: 'Acme' } }, 'reminder')!.filename).toBe('INV-7 Acme.pdf')
  })

  it('names the file as the server does when the record gives it no name, and has no viewer for a type the app cannot show', () => {
    expect(viewedDocument(ui, documents, { file_name: null }, 'pdf')!.filename).toBe('pdf.pdf')
    const quote = viewedDocument(ui, documents, {}, 'quote')!
    expect(quote.filename).toBe('quote.bin')
    expect(quote.viewer).toBeUndefined()
  })

  it('gives nothing for a document the resource does not have', () => {
    expect(viewedDocument(ui, documents, {}, 'receipt')).toBeUndefined()
  })
})
