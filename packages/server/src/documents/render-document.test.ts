import { describe, expect, it } from 'vitest'
import type { ServedDocument } from './check-documents'
import { documentFilename } from './render-document'
import { invoiceDocument } from './test-models'

const served = (filename?: string): ServedDocument => ({
  model: invoiceDocument('pdf', [], filename === undefined ? {} : { filename }),
  plan: { reads: [] } as never,
  renderer: { root: 'Document', type: 'application/pdf', extension: 'pdf', render: async () => new Uint8Array() },
})

describe('documentFilename', () => {
  it("fills the document's filename from the record", () => {
    expect(documentFilename(served('{{number}}.pdf'), { number: 'INV-7' })).toBe('INV-7.pdf')
  })

  it("names the file after the document when it has no filename, or the record's is empty", () => {
    expect(documentFilename(served(), { number: 'INV-7' })).toBe('pdf.pdf')
    expect(documentFilename(served('{{file_name}}'), { file_name: null })).toBe('pdf.pdf')
  })
})
