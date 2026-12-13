/** @jsxImportSource @protobase/layout */
import { Action, NumberField, ReferenceManyField, RecordsIterator, Show, TextField } from '@protobase/layout'
import { describe, expect, it } from 'vitest'
import { Box, Document, Page, PageNumber, Row, Text, Watermark } from './blocks'
import { documentProblems } from './check-document'

const styles = { page: { padding: 40 }, heading: { fontSize: 14 }, total: { fontWeight: 'bold' } }

describe('documentProblems', () => {
  it('takes pages of drawing blocks, text in Texts, and the layout blocks that read and show records', () => {
    const tree = (
      <Document resource="invoices" title="Invoice {{number}}" filename="{{pdf_filename}}" stored="pdf" styles={styles}>
        <Show when="number:*">
          <Page size="A4" style="page">
            <Row>
              <Text style="heading total">Invoice <TextField source="number" /></Text>
            </Row>
            <ReferenceManyField reference="invoice_lines" target="invoice_id">
              <RecordsIterator>
                <Box wrap={false}><Text><NumberField source="amount" options={{ style: 'currency', currency: '{{currency}}' }} /></Text></Box>
              </RecordsIterator>
            </ReferenceManyField>
            <PageNumber format="{page} / {pages}" fixed />
            <Watermark textStyle="heading">DRAFT</Watermark>
          </Page>
        </Show>
      </Document>
    )
    expect(documentProblems(tree)).toEqual([])
  })

  it('refuses another root, and a block a document does not draw', () => {
    expect(documentProblems(<Page />)).toEqual(['the root element is <Page>, it must be <Document>'])
    expect(documentProblems(<Document resource="invoices"><Page><Action name="send" /></Page></Document>)).toEqual([expect.stringMatching(/^<Document> › <Page> › <Action>: <Action> does not draw in a document, which takes Page, Box/)])
  })

  it('refuses drawing outside a page, a page in a page, and text outside a Text', () => {
    expect(documentProblems(<Document resource="invoices"><Box /></Document>)).toEqual(['<Document> › <Box>: <Box> draws only on a page: put it in a <Page>'])
    expect(documentProblems(<Document resource="invoices"><Page><Page /></Page></Document>)).toEqual(['<Document> › <Page> › <Page>: <Page> holds no page; put each page directly in the <Document>'])
    expect(documentProblems(<Document resource="invoices"><Page><Box>Total</Box></Page></Document>)).toEqual(['<Document> › <Page> › <Box>: holds the text "Total", which sits in a <Text>'])
    expect(documentProblems(<Document resource="invoices"><Page><TextField source="number" /></Page></Document>)).toEqual(['<Document> › <Page> › <TextField>: <TextField> writes text, so it sits in a <Text>'])
    expect(documentProblems(<Document resource="invoices"><Page><Text><Box /></Text></Page></Document>)).toEqual(['<Document> › <Page> › <Text> › <Box>: <Box> cannot sit in a <Text>, which holds text, field components and <Text>s'])
  })

  it("refuses a style no sheet has, a prop a block does not take, and a layout block's own problems", () => {
    expect(documentProblems(<Document resource="invoices" styles={styles}><Page styles={{ line: { fontSize: 9 } }}><Text style="line heading lead">x</Text></Page></Document>)).toEqual([
      '<Document> › <Page> › <Text>: "style" names "lead", which no style sheet of its page or document has',
    ])
    expect(documentProblems(<Document resource="invoices"><Page orientation={'sideways' as never} /></Document>)).toEqual(['<Document> › <Page>: "orientation" must be portrait or landscape'])
    expect(documentProblems(<Document resource="invoices"><Page><Text><Show when="number =">x</Show></Text></Page></Document>)).toEqual([expect.stringMatching(/^<Document> › <Page> › <Text> › <Show>: "when" is not a valid condition/)])
    expect(documentProblems(<Document resource="invoices" fonts={[{ family: 'Noto', src: 'fonts/noto.ttf' }]} />)).toEqual([expect.stringMatching(/^<Document>: "fonts" must be a list of fonts/)])
  })
})
