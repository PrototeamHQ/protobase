import { describe, expect, it } from 'vitest'
import { CardRow, Field, Match, Page, RecordCard, Show, Switch, Table } from '../blocks'
import { compileReadPlan } from '../compile-read-plan'
import { RecordsIterator, ReferenceManyField } from '../list-blocks'
import type { LayoutNode } from '../node'
import type { PlanRead } from '../read-plan'
import type { PlanResult } from '../run-plan'
import { field, model, nested } from '../testing/models'
import { pageText } from './page-text'

// Open tasks in a row of cards, each with its claims, and the claims' steps under each claim
const steps = ReferenceManyField({ reference: 'claim_steps', target: 'claim_id', empty: 'No steps yet', children: RecordsIterator({ children: Field({ source: 'name', label: false }) }) })
const claims = ReferenceManyField({ reference: 'task_claims', target: 'task_id', perPage: 5, children: RecordsIterator({ children: [Field({ source: 'status' }), steps] }) })
const tasks = CardRow({ resource: 'tasks', title: 'Open tasks', filter: "status = 'open'", limit: 10, children: [Field({ source: 'title' }), claims] })

const rows: Record<string, Record<string, unknown>[]> = {
  tasks: [{ id: 1, title: 'Ship it' }, { id: 2, title: 'Test it' }],
  task_claims: [{ id: 11, task_id: 1, status: 'done' }, { id: 12, task_id: 1, status: 'open' }],
  claim_steps: [{ id: 21, claim_id: 11, name: 'plan' }, { id: 22, claim_id: 11, name: 'build' }],
  workers: [{ id: 3, name: 'Ann' }],
}

// Reads that answer only once every read has started, so a read that waited for another would never answer
const waitingReads = (expected: number) => {
  const started: PlanRead[] = []
  const release: Array<() => void> = []
  const read = (planned: PlanRead) => {
    started.push(planned)
    const answer = new Promise<PlanResult>((resolve) => release.push(() => resolve({ rows: rows[planned.resource] ?? [] })))
    if (started.length === expected) for (const resolve of release) resolve()
    return answer
  }
  return { started, read }
}

const textOf = async (tree: LayoutNode, expected: number) => {
  const { plan } = compileReadPlan(tree, { models: nested })
  expect(plan.reads).toHaveLength(expected)
  const reads = waitingReads(expected)
  return { text: await pageText(tree, plan, { read: reads.read }), started: reads.started }
}

describe('pageText', () => {
  it('reads every record of a two-level page, with all reads started at once', async () => {
    const { text, started } = await textOf(Page({ title: 'Tasks', children: tasks }), 3)
    expect(started.map((read) => read.resource)).toEqual(['tasks', 'task_claims', 'claim_steps'])
    expect(text).toBe(
      [
        '# Tasks',
        '### [Open tasks](/tasks?filter=status+%3D+%27open%27)',
        '**title**: Ship it',
        '**status**: done',
        'plan',
        'build',
        '**status**: open',
        'No steps yet',
        '**title**: Test it',
      ].join('\n\n'),
    )
  })

  it("reads a RecordCard's record and a table's rows, and starts the reads under a false Show and an unmatched Match too", async () => {
    const tree = Page({
      title: 'Home',
      children: [
        RecordCard({ resource: 'tasks', recordKey: '1', children: Field({ source: 'title' }) }),
        Show({ when: "status = 'never'", children: Table({ resource: 'workers', columns: ['name'] }) }),
        Switch({ children: [Match({ when: "status = 'never'", children: Table({ resource: 'claim_steps', columns: ['name'] }) })] }),
      ],
    })
    const { text, started } = await textOf(tree, 3)
    expect(started.map((read) => read.resource)).toEqual(['tasks', 'workers', 'claim_steps'])
    expect(text).toContain('**title**: Ship it')
  })

  it('reads a table as the rows its read gave, under the labels of their fields', async () => {
    const tree = Page({ title: 'Team', children: Table({ resource: 'workers', title: 'Workers', columns: ['name'] }) })
    const { plan } = compileReadPlan(tree, { models: nested })
    const text = await pageText(tree, plan, { read: async () => ({ rows: rows.workers! }), labels: { workers: { name: { label: 'Name' } } } })
    expect(text).toBe('# Team\n\n### [Workers](/workers)\n\n| Name |\n| --- |\n| Ann |')
  })

  it('reads a table in tree mode with its parent field, each nested row indented under its parent', async () => {
    const items = model('items', [field('id', 'integer'), field('parent_id', 'integer'), field('title', 'text')])
    const tree = Page({ title: 'Plan', children: Table({ resource: 'items', title: 'Items', columns: ['title'], parent: 'parent_id' as never }) })
    const { plan } = compileReadPlan(tree, { models: { items } })
    expect(plan.reads[0]?.fields).toEqual(expect.arrayContaining(['id', 'title', 'parent_id']))
    const read = async () => ({ rows: [{ id: 1, parent_id: null, title: 'Root' }, { id: 3, parent_id: 2, title: 'Grandchild' }, { id: 2, parent_id: 1, title: 'Child' }] })
    const text = await pageText(tree, plan, { read, models: { items } })
    expect(text).toBe('# Plan\n\n### [Items](/items)\n\n| title |\n| --- |\n| Root |\n| ↳ Child |\n| \u2003↳ Grandchild |')
  })

  it('reads a block whose read failed as it reads without records', async () => {
    const tree = Page({ title: 'Tasks', children: tasks })
    const { plan } = compileReadPlan(tree, { models: nested })
    const text = await pageText(tree, plan, { read: async (planned) => (planned.resource === 'task_claims' ? Promise.reject(new Error('refused')) : { rows: rows[planned.resource]! }) })
    expect(text).toContain('[task\\_claims](/task_claims?filter=task_id+%3D+1)')
  })

  it("fills the page's own key from the record around the tree", async () => {
    const tree = Page({ title: 'Task', children: Table({ resource: 'task_claims', columns: ['status'], filter: 'task_id = {{@root.id}}' }) })
    const { plan } = compileReadPlan(tree, { models: nested, root: 'tasks' })
    const filters: Array<string | undefined> = []
    await pageText(tree, plan, { record: { id: 7 }, read: async (planned) => (filters.push(planned.filter), { rows: [] }) })
    expect(filters).toEqual(['task_id = 7'])
  })

  it("reads a RecordCard's header actions in its record, and a table inside a record by that record's rows", async () => {
    const claimTable = Table({ resource: 'claim_steps', columns: ['name'], filter: 'claim_id = {{id}}' })
    const tree = Page({ title: 'Task', children: RecordCard({ resource: 'task_claims', recordKey: '11', actions: Field({ source: 'status' }), children: claimTable }) })
    const { plan } = compileReadPlan(tree, { models: nested })
    const text = await pageText(tree, plan, { read: async (planned) => ({ rows: rows[planned.resource]! }) })
    expect(text).toContain('**status**: done')
    expect(text).toContain('| plan |\n| build |')
  })

  it('reads a table without resource as the list around it', async () => {
    const listed = ReferenceManyField({ reference: 'task_claims', target: 'task_id', perPage: 5, children: Table({ columns: ['status'] }) })
    const tree = Page({ title: 'Tasks', children: CardRow({ resource: 'tasks', limit: 10, children: listed }) })
    const { plan } = compileReadPlan(tree, { models: nested })
    const text = await pageText(tree, plan, { read: async (planned) => ({ rows: rows[planned.resource]! }) })
    expect(text).toContain('| status |\n| --- |\n| done |\n| open |')
  })
})
