/** @jsxImportSource @protobase/layout */
import { document, Document, Page, Row, Text, TextField } from '@protobase/documents'

const styles = {
  page: { padding: 48, fontSize: 11 },
  heading: { fontSize: 20, marginBottom: 16 },
  row: { justifyContent: 'space-between', marginBottom: 4 },
}

// GET /api/v1/invoices/<id>/pdf: the invoice as a PDF, drawn by the renderer the app names.
export const invoicePdf = document(
  'pdf',
  <Document resource="invoices" title="Invoice {{number}}" filename="invoice-{{number}}.pdf" styles={styles}>
    <Page size="A4" style="page">
      <Text style="heading">Invoice <TextField source="number" /></Text>
      <Text><TextField source="company_id.name" /></Text>
      <Row style="row">
        <Text>Issued</Text>
        <Text><TextField source="issued_at" /></Text>
      </Row>
      <Row style="row">
        <Text>Due</Text>
        <Text><TextField source="due_at" /></Text>
      </Row>
      <Row style="row">
        <Text>Total</Text>
        <Text><TextField source="currency_code" /> <TextField source="total" /></Text>
      </Row>
    </Page>
  </Document>,
)
