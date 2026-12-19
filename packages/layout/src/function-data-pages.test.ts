import { describe, expect, it } from 'vitest'
import { Action, CardRow, Field, Page, Show } from './blocks'
import { Text } from './elements'
import { pageProblems, treeFindings } from './check-page'
import { structureProblems } from './check-structure'
import { compileReadPlan } from './compile-read-plan'
import { FunctionData } from './form-inputs'
import { Refresh } from './refresh'
import type { LayoutNode } from './node'
import type { PageModel } from './page'
import { pruneTree } from './prune-page'
import { models } from './testing/models'

// A function read on a composed page and in a record page's blocks: read once for its block, its answer the record its
// children read and `@data.<name>` inside it, and its actions on the page's record.

const actions: Record<string, string[]> = { subscriptions: ['cancel', 'upgrade'] }
const input = { models, actions: (resource: string) => new Set(actions[resource] ?? []), functions: new Set(['plan-usage']) }
const model = (tree: LayoutNode): PageModel => ({ name: 'test', title: 'Test', tree })

const usage = (children: LayoutNode | LayoutNode[]) => FunctionData({ name: 'usage', function: 'plan-usage', query: { id: '{{id}}' }, children })

describe('a function read outside a dialog', () => {
  it('draws on a composed page, its children reading the answer and @data.<name>', () => {
    const tree = Page({ title: 'x', children: FunctionData({ name: 'usage', function: 'plan-usage', children: [Text({ children: '{{used}} of {{@data.usage.limit}}' }), Show({ when: '@data.usage.over = true', children: Text({ children: 'Over the limit' }) })] }) })
    expect(structureProblems(tree)).toEqual([])
    expect(pageProblems(model(tree), input)).toEqual([])
    expect(compileReadPlan(tree, { models }).plan.functions).toEqual([expect.objectContaining({ name: 'usage', function: 'plan-usage' })])
  })

  it("draws in a record page's blocks, its query and its actions reading the page's record", () => {
    const tree = usage([Field({ source: 'used' }), Refresh({ every: 30, children: Text({ children: '{{used}}' }) }), Action({ name: 'upgrade' })])
    expect(structureProblems(tree, { stack: [], root: 'subscriptions' })).toEqual([])
    expect(treeFindings(tree, { ...input, root: 'subscriptions' }).problems).toEqual([])
  })

  it('refuses @data.<name> outside the read it names', () => {
    const tree = Page({ title: 'x', children: [usage(Text({ children: 'x' })), Text({ children: '{{@data.usage.limit}}' })] })
    expect(pageProblems(model(tree), input).join('\n')).toContain('@data')
  })

  it('refuses a read in a row, which would call its function once per row', () => {
    const tree = Page({ title: 'x', children: CardRow({ resource: 'subscriptions', children: usage(Text({ children: 'x' })) }) })
    expect(structureProblems(tree)).toEqual([expect.stringContaining('<FunctionData> reads its function once for the block, so it sits in no row')])
  })

  it('takes no input outside a dialog', () => {
    const tree = Page({ title: 'x', children: usage([]) })
    expect(structureProblems(tree)).toEqual([])
  })

  it('is left out, with what it holds, for a caller who may not call its function', () => {
    const tree = Page({ title: 'x', children: [Text({ children: 'Plan' }), usage(Text({ children: '{{used}}' }))] })
    const pruned = pruneTree(tree, { models, permissions: {}, actions: () => new Set(), functions: () => false })
    expect(pruned?.tree.children).toEqual([expect.objectContaining({ type: 'Text' })])
  })
})
