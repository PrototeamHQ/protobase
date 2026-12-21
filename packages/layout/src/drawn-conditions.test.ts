import { describe, expect, it } from 'vitest'
import { CardRow, Match, Page, Progress, RecordCard, Show, Switch, Tab, Tabs } from './blocks'
import { Box, Text } from './elements'
import type { PageModel } from './page'
import { treeFindings } from './check-page'
import { prunePage, pruneTree, type CallerAccess } from './prune-page'
import { models, restricted } from './testing/models'

// The conditions a block draws by, read with the evaluator a Show's is: the reader, the session, relations and counts
const on = (child: ReturnType<typeof Box>) => Page({ title: 'Plan', children: RecordCard({ resource: 'subscriptions', recordKey: '1', children: child }) })
const access = (fields: CallerAccess['models']): CallerAccess => ({ models: fields, permissions: {}, actions: () => new Set(), reader: { roles: ['admin'] } })
const kept = (tree: ReturnType<typeof Page>, fields: CallerAccess['models']) => JSON.stringify(prunePage({ name: 'p', title: 'p', tree } as PageModel, [], access(fields))?.tree)

describe('the conditions a block draws by', () => {
  it('take what a Show takes, at startup and for a caller who reads them', () => {
    for (const block of [Box({ current: '@user.roles:"admin"', children: Text({ children: 'Current' }) }), Box({ current: "plan.name = 'Pro'", children: Text({ children: 'Pro' }) }), Progress({ value: 'id', failed: 'invoices.count > 0' })]) {
      expect(treeFindings(on(block), { models, actions: () => new Set() }).problems).toEqual([])
      expect(kept(on(block), models)).toContain(block.type)
    }
  })

  it('stop startup on a name that is not there, and on a slot, which the browser would not fill', () => {
    const problems = (block: ReturnType<typeof Box>) => treeFindings(on(block), { models, actions: () => new Set() }).problems.join('\n')
    const rows = (rules: string) => CardRow({ resource: 'invoices', layout: 'list', rules, children: Text({ children: '{{number}}' }) })
    expect(problems(Progress({ value: 'id', failed: 'nope > 3' }))).toContain('failed: "when": "nope" is no field of subscriptions')
    expect(problems(Box({ current: 'nope > 3' }))).toContain('current: "when": "nope" is no field of subscriptions')
    expect(problems(rows('nope > 3'))).toContain('rules: "when": "nope" is no field of invoices')
    for (const [prop, block] of [['current', Box({ current: 'id = {{id}}' })], ['failed', Progress({ value: 'id', failed: 'id = {{id}}' })], ['rules', rows('id = {{id}}')]] as const) expect(problems(block)).toContain(`${prop}: takes no {{…}}`)
  })

  it('go for a caller who cannot read them', () => {
    const tree = on(Box({ current: "plan.name = 'Pro'", children: Text({ children: 'Pro' }) }))
    expect(kept(tree, restricted({ subscriptions: ['plan'] }))).not.toContain('Pro')
  })

  it("keep a Show's condition and fallback where only its own text names a field the caller cannot read", () => {
    const show = (fallback?: string) => on(Show({ when: "status = 'active'", children: 'Active on {{plan}}', ...(fallback !== undefined && { fallback: Text({ children: fallback }) }) }) as never)
    const caller = restricted({ subscriptions: ['plan'] })
    const served = kept(show('Settled'), caller)
    expect(served).not.toContain('{{plan}}')
    expect(served).toContain("status = 'active'")
    expect(served).toContain('Settled')
    expect(kept(show('Was on {{plan}}'), caller)).not.toContain('{{plan}}')
    expect(kept(show(), caller)).not.toContain('Show')
  })

  it('leave no empty tab of a Show whose text goes and whose condition the reader alone decides', () => {
    const tabs = (fallback: string) => Page({ title: 'x', children: RecordCard({ resource: 'subscriptions', recordKey: '1', children: Tabs({ children: [Tab({ name: 'plan', label: 'Plan', children: Show({ when: '@user.roles:"admin"', fallback: Text({ children: fallback }), children: 'On {{plan}}' }) }), Tab({ name: 'state', label: 'State', children: Text({ children: '{{status}}' }) })] }) }) }) as never
    const served = (roles: string[]) => JSON.stringify(pruneTree(tabs('Ask an admin'), { models: restricted({ subscriptions: ['plan'] }), permissions: {}, actions: () => new Set(), reader: { id: '1', roles } })?.tree)
    expect(served(['admin'])).not.toContain('"Plan"')
    expect(served(['admin'])).toContain('"State"')
    expect(served(['member'])).toContain('Ask an admin')
  })

  it("keep a Match whose own text names a field the caller cannot read in its place, empty, so no later branch stands in", () => {
    const tree = on(Switch({ children: [Match({ when: "status = 'active'", children: 'Active on {{plan}}' }), Match({ when: 'status:*', children: 'Settled' })] }) as never)
    const served = kept(tree, restricted({ subscriptions: ['plan'] }))
    expect(served).not.toContain('{{plan}}')
    expect(served).toContain("status = 'active'")
    expect(served).toContain('Settled')
  })
})

