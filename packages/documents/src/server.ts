// `@protobase/documents/server`: the server's renderer of documents, which an app registers with
// `documents: { renderers: ['@protobase/documents/server'] }` in its config. It draws `Document` trees as PDFs with
// React PDF, loaded on the first document drawn.
import { pdfRenderer } from './render/render-pdf'

export default pdfRenderer
