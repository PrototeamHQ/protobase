/** @jsxImportSource @protobase/layout */
import { DateField, NumberField, RecordsIterator, ReferenceManyField, Show, TextField } from '@protobase/layout'
import { Box, Column, Document, Page, PageNumber, Row, Text, Watermark } from '../../src/blocks'

// A small invoice that draws every block of a document: a page with its styles, rows and columns of texts with field
// values, the lines of the invoice, a watermark while it is a draft and page numbers.

export const sampleStyles = {
  page: { padding: 40, fontFamily: 'Helvetica', fontSize: 10, color: '#222222' },
  heading: { fontSize: 18, fontFamily: 'Helvetica-Bold', marginBottom: 12 },
  facts: { marginBottom: 16 },
  label: { width: 80, color: '#666666' },
  table: { borderTop: '0.75pt solid #8c8c8c' },
  line: { paddingVertical: 4, borderBottom: '0.5pt solid #d0d0d0' },
  description: { flexGrow: 1 },
  amount: { width: 90, textAlign: 'right' },
  total: { marginTop: 8, fontFamily: 'Helvetica-Bold' },
  watermark: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  watermarkText: { fontSize: 120, fontFamily: 'Helvetica-Bold', color: '#d93333', opacity: 0.18, transform: 'rotate(-45deg)' },
  pageNumber: { position: 'absolute', bottom: 20, right: 40, fontSize: 8 },
} as const

export const sampleInvoice = (
  <Document resource="invoices" title="Invoice {{number}}" styles={sampleStyles}>
    <Page size="A4" style="page">
      <Text style="heading">Invoice <TextField source="number" /></Text>
      <Column style="facts">
        <Row><Text style="label">Issued</Text><Text><DateField source="issued_on" locales="en-GB" options={{ dateStyle: 'medium', timeZone: 'UTC' }} /></Text></Row>
        <Row><Text style="label">Country</Text><Text><TextField source="country" format="country" locales="en" /></Text></Row>
      </Column>
      <Box style="table">
        <ReferenceManyField reference="invoice_lines" target="invoice_id">
          <RecordsIterator>
            <Row style="line" wrap={false}>
              <Text style="description"><TextField source="description" /></Text>
              <Text style="amount"><NumberField source="amount" locales="en-IE" options={{ style: 'currency', currency: '{{currency}}' }} /></Text>
            </Row>
          </RecordsIterator>
        </ReferenceManyField>
      </Box>
      <Text style="total">Total <NumberField source="total" locales="en-IE" options={{ style: 'currency', currency: '{{currency}}' }} /></Text>
      <Show when="status = 'draft'">
        <Watermark style="watermark" textStyle="watermarkText">DRAFT</Watermark>
      </Show>
      <PageNumber format="{page} / {pages}" style="pageNumber" fixed />
    </Page>
  </Document>
)

export const sampleRecord = { id: 7, number: 'INV-0007', issued_on: '2026-10-19', country: 'IE', currency: 'EUR', total: 1534.5, status: 'draft' }

export const sampleLines = [
  { description: 'Gazelle Orange C8, frame size 57', amount: 1299 },
  { description: 'Frame lock with chain', amount: 89.5 },
  { description: 'Service: first check after 300 km', amount: 146 },
]
