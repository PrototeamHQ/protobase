import { describe, expect, it } from 'vitest'
import { Page, RecordCard } from './blocks'
import { Call } from './call'
import { pageProblems } from './check-page'
import { structureProblems } from './check-structure'
import { compileReadPlan } from './compile-read-plan'
import type { LayoutChildren } from './node'
import { pruneTree } from './prune-page'
import { models } from './testing/models'

const input = { models, actions: () => new Set<string>(), functions: new Set(['invoice-call']) }
const inInvoice = (children: LayoutChildren) => Page({ title: 'x', children: RecordCard({ resource: 'invoices', recordKey: '1', children }) })
const card = '<Page> › <RecordCard resource="invoices">'
const call = Call({ function: 'invoice-call', query: { invoice: '{{id}}' }, names: { caller: 'Caller' }, others: 'Staff member' })

describe('Call', () => {
  it("joins the call of the record around it, whose fields its query reads", () => {
    const tree = inInvoice(call)
    expect(structureProblems(tree)).toEqual([])
    expect(pageProblems({ name: 'x', title: 'x', tree }, input)).toEqual([])
    expect(compileReadPlan(tree, { models }).plan.reads[0]!.fields).toContain('id')
  })

  it('needs a record, and takes names as text only', () => {
    expect(structureProblems(Page({ title: 'x', children: call }))).toEqual([`<Page> › <Call>: needs a record: put it inside a RecordCard, a CardRow or a RecordsIterator`])
    expect(structureProblems(inInvoice(Call({ function: 'invoice-call', names: { caller: 3 } as unknown as Record<string, string> })))[0]).toContain('"names" must be names by member')
  })

  it("fails on a function the app does not have, and on a query slot the record cannot fill", () => {
    expect(pageProblems({ name: 'x', title: 'x', tree: inInvoice(Call({ function: 'invoice-cal' })) }, input)).toEqual([`${card} › <Call>: no function "invoice-cal"; add functions/invoice-cal.ts`])
    expect(pageProblems({ name: 'x', title: 'x', tree: inInvoice(Call({ function: 'invoice-call', query: { invoice: '{{nope}}' } })) }, input)[0]).toContain('"nope"')
  })

  it('is left out for a caller who may not call its function', () => {
    const access = (functions: (name: string) => boolean) => ({ models, permissions: {}, actions: () => new Set<string>(), functions })
    expect(JSON.stringify(pruneTree(inInvoice(call), access(() => true))!.tree)).toContain('"Call"')
    expect(JSON.stringify(pruneTree(inInvoice(call), access(() => false))?.tree ?? null)).not.toContain('"Call"')
  })
})
