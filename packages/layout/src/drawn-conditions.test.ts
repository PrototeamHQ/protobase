import { describe, expect, it } from 'vitest'
import { Page, Progress, RecordCard } from './blocks'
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
})
