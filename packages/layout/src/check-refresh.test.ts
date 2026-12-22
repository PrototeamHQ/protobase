import { describe, expect, it } from 'vitest'
import { Page, RecordCard } from './blocks'
import { pageProblems } from './check-page'
import { structureProblems } from './check-structure'
import { compileReadPlan } from './compile-read-plan'
import { Field } from './blocks'
import { LogStream } from './log-stream'
import type { LayoutChildren } from './node'
import { pruneTree } from './prune-page'
import { Refresh } from './refresh'
import { renderText } from './text/render-text'
import { models } from './testing/models'

const input = { models, actions: () => new Set<string>(), functions: new Set(['invoice-log']) }
const inInvoice = (children: LayoutChildren) => Page({ title: 'x', children: RecordCard({ resource: 'invoices', recordKey: '1', children }) })
const card = '<Page> › <RecordCard resource="invoices">'
const hidden = (name: string) => ({ ...models, invoices: { ...models.invoices!, fields: Object.fromEntries(Object.entries(models.invoices!.fields).filter(([field]) => field !== name)) } })
const access = (over: Partial<Parameters<typeof pruneTree>[1]> = {}) => ({ models, permissions: {}, actions: () => new Set<string>(), functions: () => true, ...over })

describe('Refresh', () => {
  it('reads its condition from the record around it, which the read asks for', () => {
    const tree = inInvoice(Refresh({ every: 5, when: "status = 'open'", children: Field({ source: 'total' }) }))
    expect(structureProblems(tree)).toEqual([])
    expect(pageProblems({ name: 'x', title: 'x', tree }, input)).toEqual([])
    expect(compileReadPlan(tree, { models }).plan.reads[0]!.fields).toEqual(expect.arrayContaining(['status', 'total']))
  })

  it('takes a whole number of seconds and a condition that parses and names a field', () => {
    expect(structureProblems(inInvoice(Refresh({ every: 0.5, children: [] })))[0]).toContain('"every" must be a positive whole number')
    expect(structureProblems(inInvoice(Refresh({ every: 5, when: 'status ==', children: [] })))[0]).toContain('"when" is not a valid condition')
    expect(pageProblems({ name: 'x', title: 'x', tree: inInvoice(Refresh({ every: 5, when: "staus = 'open'", children: [] })) }, input)[0]).toContain('staus')
  })

  it('is left out, as a Show is, when the caller cannot read its condition, and reads as what it holds', () => {
    const tree = inInvoice(Refresh({ every: 5, when: "status = 'open'", children: Field({ source: 'total' }) }))
    expect(JSON.stringify(pruneTree(tree, access())!.tree)).toContain('"Refresh"')
    expect(JSON.stringify(pruneTree(tree, access({ models: hidden('status') }))?.tree ?? null)).not.toContain('"Refresh"')
    expect(renderText(Refresh({ every: 5, children: Field({ source: 'total', label: 'Total' }) }), { record: { total: 12 } })).toBe('**Total**: 12')
  })
})

describe('LogStream', () => {
  const log = LogStream({ function: 'invoice-log', query: { invoice: '{{id}}' }, title: 'Log' })

  it("reads its function's log with a query from the record around it", () => {
    const tree = inInvoice(log)
    expect(structureProblems(tree)).toEqual([])
    expect(pageProblems({ name: 'x', title: 'x', tree }, input)).toEqual([])
    expect(compileReadPlan(tree, { models }).plan.reads[0]!.fields).toContain('id')
  })

  it('fails on a function the app does not have and a query slot the record cannot fill, and is left out for a caller who may not call it', () => {
    expect(pageProblems({ name: 'x', title: 'x', tree: inInvoice(LogStream({ function: 'invoice-logs' })) }, input)).toEqual([`${card} › <LogStream>: no function "invoice-logs"; add functions/invoice-logs.ts`])
    expect(pageProblems({ name: 'x', title: 'x', tree: inInvoice(LogStream({ function: 'invoice-log', query: { invoice: '{{nope}}' } })) }, input)[0]).toContain('"nope"')
    expect(JSON.stringify(pruneTree(inInvoice(log), access({ functions: () => false }))?.tree ?? null)).not.toContain('"LogStream"')
  })

  it('reads as its title', () => {
    expect(renderText(log)).toBe('**Log**')
  })
})
