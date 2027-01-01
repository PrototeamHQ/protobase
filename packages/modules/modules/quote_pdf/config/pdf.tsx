/** @jsxImportSource @protobase/layout */
import { Column, document, Document, Page, RecordRepeater, RelatedList, Row, Show, Text, TextField } from '@protobase/documents'

const styles = {
  page: { padding: 48, fontSize: 11 },
  heading: { fontSize: 20, marginBottom: 16 },
  subheading: { fontSize: 13, marginTop: 20, marginBottom: 8 },
  row: { justifyContent: 'space-between', marginBottom: 4 },
  description: { flexGrow: 1, flexShrink: 1, flexBasis: 0, paddingRight: 8 },
  // Options share the width, three to a row
  options: { flexWrap: 'wrap', gap: 12 },
  option: { flexGrow: 1, flexShrink: 1, flexBasis: '30%', maxWidth: '48%', padding: 12, border: '1pt solid #c8c8c8' },
  name: { fontSize: 14, marginBottom: 4 },
  mark: { fontSize: 9, marginBottom: 4 },
  about: { marginBottom: 8 },
  total: { fontFamily: 'Helvetica-Bold' },
}

const Line = (
  <Row style="row" wrap={false}>
    <Text style="description"><TextField source="quantity" /> x <TextField source="description" /></Text>
    <Text><TextField source="line_total" /></Text>
  </Row>
)

// GET /api/v1/quotes/<id>/pdf: the quote as a PDF, its options side by side, drawn by the renderer the app names.
export const quotePdf = document(
  'pdf',
  <Document resource="quotes" title="Quote {{number}}" filename="quote-{{number}}.pdf" styles={styles}>
    <Page size="A4" style="page">
      <Text style="heading">Quote <TextField source="number" /></Text>
      <Text><TextField source="company_id.name" /></Text>
      <Row style="row">
        <Text>Issued</Text>
        <Text><TextField source="issued_at" /></Text>
      </Row>
      <Row style="row">
        <Text>Valid until</Text>
        <Text><TextField source="valid_until" /></Text>
      </Row>
      <RelatedList reference="quote_lines" target="quote_id" filter="NOT option_id:*" sort={['position']}>
        <RecordRepeater>
          <Show when="@first = true">
            <Text style="subheading"><Show when="option_count > 0" fallback="What we offer">In every option, included in each total</Show></Text>
          </Show>
          {Line}
        </RecordRepeater>
      </RelatedList>
      <Show when="option_count > 0">
        <Text style="subheading">Your options</Text>
        <Row style="options">
          <RelatedList reference="quote_options" target="quote_id" sort={['position']}>
            <RecordRepeater>
              <Column style="option" wrap={false}>
                <Text style="name"><TextField source="name" /></Text>
                <Show when="recommended"><Text style="mark">Recommended</Text></Show>
                <Show when="id = @root.chosen_option_id"><Text style="mark">Your choice</Text></Show>
                <Text style="about"><TextField source="description" /></Text>
                <RelatedList reference="quote_lines" target="option_id" sort={['position']}>
                  <RecordRepeater>{Line}</RecordRepeater>
                </RelatedList>
                <Row style="row">
                  <Text>Subtotal</Text>
                  <Text><TextField source="subtotal" /></Text>
                </Row>
                <Row style="row">
                  <Text>VAT</Text>
                  <Text><TextField source="vat" /></Text>
                </Row>
                <Row style="row">
                  <Text style="total">Total</Text>
                  <Text style="total"><TextField source="@root.currency_code" /> <TextField source="total" /></Text>
                </Row>
              </Column>
            </RecordRepeater>
          </RelatedList>
        </Row>
      </Show>
      <Show when="option_count = 0">
        <Row style="row">
          <Text>Subtotal</Text>
          <Text><TextField source="subtotal" /></Text>
        </Row>
        <Row style="row">
          <Text>VAT</Text>
          <Text><TextField source="vat" /></Text>
        </Row>
        <Row style="row">
          <Text style="total">Total</Text>
          <Text style="total"><TextField source="currency_code" /> <TextField source="total" /></Text>
        </Row>
      </Show>
    </Page>
  </Document>,
)
