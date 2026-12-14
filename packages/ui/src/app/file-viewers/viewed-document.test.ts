import { describe, expect, it } from 'vitest'
import type { ProjectUi } from '../pages/project-ui'
import { viewedDocument } from './viewed-document'

const client = { documentUrl: (resource: unknown, key: unknown, name: string) => `https://api.example.com/api/v1/${String(resource)}/${String(key)}/${name}` }
const documents = [
  { name: 'pdf', type: 'application/pdf', extension: 'pdf', filename: '{{file_name}}' },
  { name: 'quote', type: 'application/x-unviewed', extension: 'bin' },
]
// An app with a viewer of PDF files, as the PDF viewer plugin registers one
const pdfViewer = { component: () => null }
const ui = { fileViewers: { 'application/pdf': pdfViewer } } as unknown as ProjectUi
const at = (record: Record<string, unknown>) => ({ resource: 'invoices', key: '7', record })

describe('viewedDocument', () => {
  it("opens the record's document at its API address, named from the record, in the app's viewer for its type", () => {
    const viewed = viewedDocument(ui, client, documents, at({ file_name: 'INV-7.pdf' }), 'pdf')!
    expect(viewed.file).toEqual({ uri: 'https://api.example.com/api/v1/invoices/7/pdf', name: 'INV-7.pdf', type: 'application/pdf', url: 'https://api.example.com/api/v1/invoices/7/pdf' })
    expect(viewed.viewer).toBe(pdfViewer)
  })

  it('names the file as the server does when the record gives it no name, and has no viewer for a type the app cannot show', () => {
    expect(viewedDocument(ui, client, documents, at({ file_name: null }), 'pdf')!.file.name).toBe('pdf.pdf')
    const quote = viewedDocument(ui, client, documents, at({}), 'quote')!
    expect(quote.file.name).toBe('quote.bin')
    expect(quote.viewer).toBeUndefined()
  })

  it('gives nothing for a document the resource does not have', () => {
    expect(viewedDocument(ui, client, documents, at({}), 'receipt')).toBeUndefined()
  })
})
