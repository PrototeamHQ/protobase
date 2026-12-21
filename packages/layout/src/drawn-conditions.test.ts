import { describe, expect, it } from 'vitest'
import { Match, Page, Progress, RecordCard, Switch } from './blocks'
import { Box, Text } from './elements'
import type { PageModel } from './page'
import { treeFindings } from './check-page'
import { prunePage, type CallerAccess } from './prune-page'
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

  it('go for a caller who cannot read them', () => {
    const tree = on(Box({ current: "plan.name = 'Pro'", children: Text({ children: 'Pro' }) }))
    expect(kept(tree, restricted({ subscriptions: ['plan'] }))).not.toContain('Pro')
  })

  it("keep a Match whose own text names a field the caller cannot read in its place, empty, so no later branch stands in", () => {
    const tree = on(Switch({ children: [Match({ when: "status = 'active'", children: 'Active on {{plan}}' }), Match({ when: 'status:*', children: 'Settled' })] }) as never)
    const served = kept(tree, restricted({ subscriptions: ['plan'] }))
    expect(served).not.toContain('{{plan}}')
    expect(served).toContain("status = 'active'")
    expect(served).toContain('Settled')
  })
})

