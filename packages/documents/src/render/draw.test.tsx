/** @jsxImportSource @protobase/layout */
import { evaluateCondition, NumberField, parseCondition, RecordsIterator, ReferenceField, ReferenceManyField, scopeValue, Show, TextField, type LayoutNode, type ValueScope } from '@protobase/layout'
import type { DocumentData } from '@protobase/server'
import { Fragment, type ReactElement } from 'react'
import { describe, expect, it } from 'vitest'
import { Box, Column, Document, Page, PageNumber, Row, Text, Watermark } from '../blocks'
import { drawDocument } from './draw'

// The data of an invoice whose reading blocks give the rows `rows` holds by their pointer, its conditions decided on
// the values where they sit.
const dataOf = (record: Record<string, unknown>, rows: Record<string, Record<string, unknown>[]> = {}): DocumentData => ({
  scope: { stack: [], root: record },
  rows: (pointer) => rows[pointer] ?? [],
  value: async (path, scope) => scopeValue(scope, path),
  holds: async (when: string, scope: ValueScope) => {
    const parsed = parseCondition(when)
    return parsed.ok && evaluateCondition(parsed, Object.fromEntries(parsed.paths.map((path) => [path, scopeValue(scope, path)])))
  },
})

const draw = async (tree: LayoutNode, data = dataOf({ number: 'INV-7', total: 1234.5, currency: 'EUR', status: 'draft' })) => drawDocument(tree, data)

type Element = ReactElement<{ children?: unknown; style?: unknown; [prop: string]: unknown }>

// The element's children as React gives them: one, or a list
const childrenOf = (element: ReactElement): unknown[] => {
  const { children } = (element as Element).props
  return children === undefined ? [] : Array.isArray(children) ? children : [children]
}

// The first page of the drawn document
const firstPage = async (page: LayoutNode, styles = {}) => childrenOf((await draw(<Document resource="invoices" styles={styles}>{page}</Document>)).element)[0] as Element

describe('drawDocument', () => {
  it("draws the root as React PDF's Document, with its title filled from the record", async () => {
    const { element } = await draw(<Document resource="invoices" title="Invoice {{number}}" author="Shop" />)
    expect(element.type).toBe('DOCUMENT')
    expect(element.props).toMatchObject({ title: 'Invoice INV-7', author: 'Shop' })
  })

  it('draws a Page as one PAGE, with its own styles after those of the document', async () => {
    const page = await firstPage(<Page size="A4" orientation="landscape" style="page" styles={{ page: { padding: 30 } }} />, { page: { padding: 40 } })
    expect(page.type).toBe('PAGE')
    expect(page.props).toMatchObject({ size: 'A4', orientation: 'landscape', style: { padding: 30 } })
  })

  it('draws Box, Row and Column as one VIEW each, a Row and a Column with their direction before their own styles', async () => {
    const styles = { line: { padding: 2 } }
    const page = await firstPage(<Page><Box style="line" wrap={false} /><Row style="line" fixed /><Column /></Page>, styles)
    const [box, row, column] = childrenOf(page) as Element[]
    expect([box!.type, row!.type, column!.type]).toEqual(['VIEW', 'VIEW', 'VIEW'])
    expect(box!.props).toMatchObject({ wrap: false, style: { padding: 2 } })
    expect(row!.props).toMatchObject({ fixed: true, style: [{ flexDirection: 'row' }, { padding: 2 }] })
    expect(column!.props.style).toEqual({ flexDirection: 'column' })
  })

  it("draws a Text as one TEXT of its runs joined, field values written as a page writes them, and the names' styles in order", async () => {
    const styles = { heading: { fontSize: 14 }, total: { fontWeight: 'bold' } }
    const page = await firstPage(
      <Page>
        <Text style="heading total">
          Total <NumberField source="total" locales="en-IE" options={{ style: 'currency', currency: '{{currency}}' }} /> for <TextField source="number" />
        </Text>
      </Page>,
      styles,
    )
    const [text] = childrenOf(page) as Element[]
    expect(text!.type).toBe('TEXT')
    expect(text!.props.style).toEqual([{ fontSize: 14 }, { fontWeight: 'bold' }])
    expect(childrenOf(text!)).toEqual(['Total €1,234.50 for INV-7'])
  })

  it('draws nothing for a Text whose values are all empty', async () => {
    const page = await firstPage(<Page><Text><TextField source="missing" /></Text></Page>)
    expect(childrenOf(page)).toEqual([null])
  })

  it('draws a Watermark as a fixed VIEW holding one TEXT', async () => {
    const styles = { mark: { position: 'absolute' }, markText: { fontSize: 120 } }
    const page = await firstPage(<Page><Watermark style="mark" textStyle="markText">DRAFT</Watermark></Page>, styles)
    const [view] = childrenOf(page) as Element[]
    expect(view!.type).toBe('VIEW')
    expect(view!.props).toMatchObject({ fixed: true, style: { position: 'absolute' } })
    const [text] = childrenOf(view!) as Element[]
    expect(text!.type).toBe('TEXT')
    expect(text!.props.style).toEqual({ fontSize: 120 })
    expect(childrenOf(text!)).toEqual(['DRAFT'])
  })

  it('draws a PageNumber as one TEXT that writes the page and the pages', async () => {
    const page = await firstPage(<Page><PageNumber format="{page} / {pages}" fixed /></Page>)
    const [text] = childrenOf(page) as Element[]
    expect(text!.type).toBe('TEXT')
    expect(text!.props.fixed).toBe(true)
    expect((text!.props.render as (pages: { pageNumber: number; totalPages: number }) => string)({ pageNumber: 2, totalPages: 3 })).toBe('2 / 3')
  })

  it('draws a Show as a fragment of its children when its condition holds, and its fallback when not', async () => {
    const page = await firstPage(
      <Page>
        <Show when="status = 'draft'"><Box /></Show>
        <Show when="status = 'issued'" fallback={<Column />}><Row /></Show>
      </Page>,
    )
    const [shown, fallback] = childrenOf(page) as Element[]
    expect(shown!.type).toBe(Fragment)
    expect((childrenOf(shown!) as Element[]).map((child) => child.type)).toEqual(['VIEW'])
    expect(fallback!.type).toBe(Fragment)
    expect((childrenOf(fallback!)[0] as Element).props.style).toEqual({ flexDirection: 'column' })
  })

  it("draws a list's records in fragments, each record's values where its iterator sits", async () => {
    const lines = [{ description: 'Bike' }, { description: 'Lock' }]
    const tree = (
      <Document resource="invoices">
        <Page>
          <ReferenceManyField reference="invoice_lines" target="invoice_id">
            <RecordsIterator>
              <Text><TextField source="description" /></Text>
            </RecordsIterator>
          </ReferenceManyField>
        </Page>
      </Document>
    )
    const { element } = await draw(tree, dataOf({ id: 7 }, { '/children/0/children/0': lines }))
    const list = childrenOf(childrenOf(element)[0] as Element)[0] as Element
    expect(list.type).toBe(Fragment)
    const iterated = childrenOf(list)[0] as Element
    const texts = (childrenOf(iterated) as Element[]).map((row) => childrenOf(childrenOf(row)[0] as Element))
    expect(texts).toEqual([['Bike'], ['Lock']])
  })

  it("draws a reference's record around its children, and nothing when it has none", async () => {
    const tree = (
      <Document resource="invoices">
        <Page>
          <ReferenceField source="client_id" reference="clients">
            <Text><TextField source="name" /></Text>
          </ReferenceField>
        </Page>
      </Document>
    )
    const { element } = await draw(tree, dataOf({ client_id: 3 }, { '/children/0/children/0': [{ name: 'Ada' }] }))
    const reference = childrenOf(childrenOf(element)[0] as Element)[0] as Element
    expect(childrenOf(childrenOf(reference)[0] as Element)).toEqual(['Ada'])
    const { element: none } = await draw(tree, dataOf({ client_id: null }))
    expect(childrenOf(childrenOf(none)[0] as Element)).toEqual([null])
  })

  it('lists every text it prints with the styles that choose its font, inherited, and its textTransform done', async () => {
    const styles = { body: { fontFamily: 'Helvetica', fontStyle: 'italic' }, bold: { fontWeight: 'bold' }, caps: { textTransform: 'uppercase' }, plain: { textTransform: 'none' } }
    const { printed } = await drawDocument(
      <Document resource="invoices" styles={styles}>
        <Page style="body">
          <Text>Invoice</Text>
          <Box style="bold caps"><Text>µm</Text><Text style="plain">µg</Text><PageNumber format="p {page}" /></Box>
          <Watermark style="caps" textStyle="bold">draft</Watermark>
        </Page>
      </Document>,
      dataOf({}),
    )
    const body = { fontFamily: 'Helvetica', fontStyle: 'italic' }
    const caps = { ...body, fontWeight: 'bold', textTransform: 'uppercase' }
    expect(printed).toHaveLength(5)
    expect(printed).toEqual(expect.arrayContaining([
      { text: 'Invoice', style: body },
      { text: '\u039cM', style: caps },
      { text: 'µg', style: { ...caps, textTransform: 'none' } },
      { text: 'P 0123456789', style: caps },
      { text: 'DRAFT', style: caps },
    ]))
  })

  it("lists the text a layout block draws inside a Text or a Watermark, a nested Text's once and in its own font", async () => {
    const styles = { bold: { fontFamily: 'Helvetica-Bold' } }
    const { printed } = await drawDocument(
      <Document resource="invoices" styles={styles}>
        <Page>
          <Text>No. <Show when="status = 'draft'">漢<Text style="bold">字</Text></Show></Text>
          <Watermark><Show when="status = 'draft'">稿</Show></Watermark>
        </Page>
      </Document>,
      dataOf({ status: 'draft' }),
    )
    expect(printed.map(({ text, style }) => [text, style.fontFamily]).sort()).toEqual([['No. ', undefined], ['字', 'Helvetica-Bold'], ['漢', undefined], ['稿', undefined]])
  })
})
