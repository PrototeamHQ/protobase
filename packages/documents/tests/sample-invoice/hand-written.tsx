import { createElement as h } from 'react'
import { Document, Page, Text, View } from '../../src/pdf'
import { sampleLines, sampleRecord, sampleStyles as s } from './invoice'

// The sample invoice written by hand with React PDF's components, as an app wrote its documents before `document()`.
// Its values are written as the field components write them.
const money = (amount: number) => new Intl.NumberFormat('en-IE', { style: 'currency', currency: sampleRecord.currency }).format(amount)

export const handWrittenInvoice = h(
  Document,
  { title: `Invoice ${sampleRecord.number}` },
  h(
    Page,
    { size: 'A4', style: s.page },
    h(Text, { style: s.heading }, `Invoice ${sampleRecord.number}`),
    h(
      View,
      { style: [{ flexDirection: 'column' }, s.facts] },
      h(View, { style: { flexDirection: 'row' } }, h(Text, { style: s.label }, 'Issued'), h(Text, null, '19 Oct 2026')),
      h(View, { style: { flexDirection: 'row' } }, h(Text, { style: s.label }, 'Country'), h(Text, null, 'Ireland')),
    ),
    h(
      View,
      { style: s.table },
      ...sampleLines.map((line) => h(View, { style: [{ flexDirection: 'row' }, s.line], wrap: false }, h(Text, { style: s.description }, line.description), h(Text, { style: s.amount }, money(line.amount)))),
    ),
    h(Text, { style: s.total }, `Total ${money(sampleRecord.total)}`),
    h(View, { fixed: true, style: s.watermark }, h(Text, { style: s.watermarkText }, 'DRAFT')),
    h(Text, { fixed: true, style: s.pageNumber, render: ({ pageNumber, totalPages }: { pageNumber: number; totalPages: number }) => `${pageNumber} / ${totalPages}` }),
  ),
)
