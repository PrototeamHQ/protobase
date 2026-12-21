import { describe, expect, it } from 'vitest'
import { Field, Link, Page, RecordCard } from './blocks'
import { pageProblems } from './check-page'
import { structureProblems } from './check-structure'
import { Details, Summary } from './details'
import { Text } from './elements'
import { BooleanField, ChipField, DateField, DateRangeField, NumberField, TextField, UrlField } from './inline-fields'
import type { LayoutChildren } from './node'
import { models } from './testing/models'

const input = { models, actions: () => new Set<string>() }
const inInvoice = (children: LayoutChildren) => Page({ title: 'x', children: RecordCard({ resource: 'invoices', recordKey: '1', children }) })
const card = '<Page> › <RecordCard resource="invoices">'

describe('field components and Details', () => {
  it('take field components inline in a Text, a Link and a Summary', () => {
    const tree = inInvoice([
      Text({ children: ['Invoice ', TextField({ source: 'number' }), ' of ', DateField({ source: 'issuedOn', locales: 'nl-NL', options: { dateStyle: 'long' } }), ': ', NumberField({ source: 'total', options: { style: 'currency', currency: 'EUR' } }), ChipField({ source: 'status' })] }),
      Link({ to: { kind: 'record', resource: 'invoices', key: '{{id}}' }, children: TextField({ source: 'number' }) }),
      Details({ children: [Summary({ children: ['Memo ', TextField({ source: 'memo', emptyText: 'none' })] }), Text({ children: TextField({ source: 'memo' }) })] }),
    ])
    expect(structureProblems(tree)).toEqual([])
    expect(pageProblems({ name: 'x', title: 'x', tree }, input)).toEqual([])
  })

  it('fail on a source no record around them has, naming the closest field', () => {
    const tree = inInvoice(Text({ children: TextField({ source: 'numbr' }) }))
    expect(pageProblems({ name: 'x', title: 'x', tree }, input)).toEqual([`${card} › <Text> › <TextField source="numbr">: "numbr" is no field of invoices; did you mean number?`])
  })

  it('need a record around them', () => {
    expect(structureProblems(Page({ title: 'x', children: Text({ children: BooleanField({ source: 'paid' }) }) }))).toEqual([
      '<Page> › <Text> › <BooleanField source="paid">: needs a record: put it inside a RecordCard, a CardRow or a RecordRepeater',
    ])
  })

  it('refuse a Field that still names its field by name', () => {
    expect(structureProblems(inInvoice(Field({ name: 'number' } as never)))).toEqual([
      `${card} › <Field name="number">: unknown prop "name"; it takes source, label, format, emptyText, className`,
      `${card} › <Field name="number">: "source" is required`,
    ])
  })

  it('refuse a DateField that shows nothing, and options Intl does not take', () => {
    expect(structureProblems(inInvoice(DateField({ source: 'issuedOn', showDate: false })))).toEqual([`${card} › <DateField source="issuedOn">: cannot have showTime and showDate false at the same time`])
    expect(structureProblems(inInvoice(NumberField({ source: 'total', options: { style: 'currency' } })))).toEqual([
      `${card} › <NumberField source="total">: "locales" or "options" holds a locale or an option Intl does not take, or a value it does not take for one`,
    ])
    const optionProblem = `${card} › <DateField source="issuedOn">: "locales" or "options" holds a locale or an option Intl does not take, or a value it does not take for one`
    expect(structureProblems(inInvoice(DateField({ source: 'issuedOn', options: { timeStyle: 'short' } })))).toEqual([optionProblem])
    expect(structureProblems(inInvoice(DateField({ source: 'issuedOn', showDate: false, showTime: true, options: { dateStyle: 'full' } })))).toEqual([optionProblem])
    expect(structureProblems(inInvoice(DateField({ source: 'issuedOn', showTime: true, options: { dateStyle: 'full', timeStyle: 'short' } })))).toEqual([])
    expect(structureProblems(inInvoice(DateField({ source: 'issuedOn', format: 'relative', showTime: true })))[0]).toMatch(/format="relative" takes no showDate/)
    expect(structureProblems(inInvoice(DateField({ source: 'issuedOn', format: 'relative-short', showTime: true })))[0]).toMatch(/format="relative-short" takes no showDate/)
  })

  it('take options that read the record, checked with a value Intl takes for them', () => {
    expect(structureProblems(inInvoice(Text({ children: NumberField({ source: 'total', locales: 'en-IE', options: { style: 'currency', currency: '{{number}}' } }) })))).toEqual([])
    expect(structureProblems(inInvoice(Text({ children: TextField({ source: 'number', format: 'currencySign', locales: 'en-IE' }) })))).toEqual([])
  })

  it('take counts of digits that read the record wherever some count fits the other options', () => {
    const number = (options: Record<string, string | number>) => structureProblems(inInvoice(Text({ children: NumberField({ source: 'total', options }) })))
    expect(number({ roundingIncrement: 5, minimumFractionDigits: '{{id}}', maximumFractionDigits: '{{id}}' })).toEqual([])
    expect(number({ roundingIncrement: 5, minimumFractionDigits: '{{id}}', maximumFractionDigits: 2 })).toEqual([])
    expect(number({ style: 'bogus', maximumFractionDigits: '{{id}}' })).toEqual([expect.stringContaining('an option Intl does not take')])
  })

  it('read both ends of a DateRangeField, and refuse options Intl does not take', () => {
    const range = (to: string, options?: Record<string, string>) => inInvoice(Text({ children: DateRangeField({ source: 'issuedOn', to, ...(options && { options }) }) }))
    expect(structureProblems(range('issuedOn', { timeStyle: 'short' }))).toEqual([`${card} › <Text> › <DateRangeField source="issuedOn">: "locales" or "options" holds a locale or an option Intl does not take, or a value it does not take for one`])
    expect(pageProblems({ name: 'x', title: 'x', tree: range('issuedOm') }, input)).toEqual([`${card} › <Text> › <DateRangeField source="issuedOn">: "issuedOm" is no field of invoices; did you mean issuedOn?`])
    expect(pageProblems({ name: 'x', title: 'x', tree: range('issuedOn', { month: 'short', timeZone: 'UTC' }) }, input)).toEqual([])
  })

  it("refuse a DateRangeField's sameYear Intl does not take, which only a period within one year would use", () => {
    const range = (sameYear: Record<string, string>) => structureProblems(inInvoice(Text({ children: DateRangeField({ source: 'issuedOn', to: 'issuedOn', options: { year: 'numeric' }, sameYear }) })))
    expect(range({ month: 'bogus' })).toEqual([`${card} › <Text> › <DateRangeField source="issuedOn">: "locales" or "sameYear" holds a locale or an option Intl does not take, or a value it does not take for one`])
    expect(range({ month: 'long', day: 'numeric' })).toEqual([])
  })

  it('refuse a path in Intl options no record around them has', () => {
    const tree = inInvoice(Text({ children: [NumberField({ source: 'total', options: { style: 'currency', currency: '{{curency}}' } }), DateRangeField({ source: 'issuedOn', to: 'issuedOn', sameYear: { timeZone: '{{memoo}}' } })] }))
    expect(pageProblems({ name: 'x', title: 'x', tree }, input)).toEqual([expect.stringContaining('options: "curency" is no field'), expect.stringContaining('sameYear: "memoo" is no field')])
  })

  it('refuse a UrlField in a Link, which would be a link in a link', () => {
    const tree = inInvoice(Link({ href: 'https://example.com', children: UrlField({ source: 'memo' }) }))
    expect(structureProblems(tree)).toEqual([`${card} › <Link>: holds another link at <UrlField source="memo">; a link cannot contain a link`])
  })

  it('take one Summary as the first child of a Details, and a Summary nowhere else', () => {
    expect(structureProblems(Page({ title: 'x', children: Details({ children: Text({ children: 'Body' }) }) }))).toEqual(['<Page> › <Details>: takes one <Summary>, as its first child: the line shown while it is closed'])
    expect(structureProblems(Page({ title: 'x', children: Summary({ children: 'Alone' }) }))).toEqual(['<Page>: holds a <Summary>, which only a <Details> takes'])
    expect(structureProblems(Page({ title: 'x', children: Details({ children: Summary({ children: Text({ children: 'Block' }) }) }) }))).toEqual([
      '<Page> › <Details> › <Summary>: holds text, <Link>s, <Text as="span">s and field components such as <TextField> only',
    ])
  })
})
