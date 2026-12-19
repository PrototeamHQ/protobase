import { describe, expect, it } from 'vitest'
import pdfViewer from './index'

describe('the PDF viewer plugin', () => {
  it('still attaches, and registers no viewer, as the admin app opens PDF files itself', () => {
    expect(pdfViewer.name).toBe('pdf-viewer')
    expect(pdfViewer.fileViewers).toBeUndefined()
  })
})
