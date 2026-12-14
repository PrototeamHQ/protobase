// `@protobase/documents/pdf`: PDF documents an app writes as React components (`definePdf`) and React PDF's components
// they are built from. Its components are only names the renderer knows its elements by, and `definePdf` loads React
// PDF's renderer on the first document it renders, so importing it loads nothing of React PDF.
export * from './pdf/components'
export { definePdf, type PdfComponent, type PdfOptions, type PdfTemplate } from './pdf/define-pdf'
