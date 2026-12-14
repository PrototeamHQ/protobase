/** @jsxImportSource @protobase/layout */
import { document, Document, Page, Text, TextField } from '@protobase/documents'

// GET /api/v1/invoices/<id>/pdf: the invoice as a PDF, drawn by the renderer protobase.config.ts names.
export const invoicePdf = document(
  'pdf',
  <Document resource="invoices" title="Invoice {{number}}" filename="invoice-{{number}}.pdf">
    <Page size="A4">
      <Text>Invoice <TextField source="number" /></Text>
      <Text><TextField source="company_id.name" /></Text>
    </Page>
  </Document>,
)
