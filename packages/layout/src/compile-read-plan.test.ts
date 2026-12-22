import { describe, expect, it } from 'vitest'
import { Action, Card, CardRow, Chart, Field, Page, Progress, RecordCard, RecordCards, Show, Stat, Table } from './blocks'
import { Box, Text } from './elements'
import { ProgressSteps } from './progress-steps'
import { FunctionData, Input } from './form-inputs'
import { Form } from './page-form'
import { customElement as component } from './testing/custom-element'
import { compileReadPlan } from './compile-read-plan'
import { elementAt } from './element-at'
import { RecordRepeater, LinkedRecords, LinkedRecord, RelatedList } from './list-blocks'
import { TextField } from './inline-fields'
import { field, model, nested } from './testing/models'
import type { LayoutNode } from './node'

const models = {
  ...nested,
  tasks: model('tasks', [field('id', 'integer', { readOnly: true }), field('title', 'text'), field('status', 'text'), field('waits', 'json'), field('owner_id', 'integer'), field('project_id', 'integer')]),
  projects: model('projects', [field('id', 'integer', { readOnly: true }), field('name', 'text')]),
}

const plan = (tree: LayoutNode, root?: string) => compileReadPlan(tree, { models, ...(root && { root }) })
const reads = (tree: LayoutNode, root?: string) => plan(tree, root).plan.reads

// Open tasks, the newest first, ten of them
const openTasks = (...children: LayoutNode[]) => CardRow({ resource: 'tasks', filter: "status = 'open'", sort: ['id desc'], limit: 10, children })
const taskClaims = `related(task_id, tasks.id, (status = "open"), "id desc", 10)`

describe('compileReadPlan', () => {
  it('plans one read per data block, none waiting for another', () => {
    const tree = Page({ title: 'Home', children: [Stat({ label: 'Open', resource: 'tasks', filter: "status = 'open'" }), Table({ resource: 'workers', columns: ['name'] }), Chart({ resource: 'task_claims', groupBy: 'status' })] })
    expect(reads(tree)).toEqual([
      { block: '/children/0', kind: 'count', resource: 'tasks', filter: 'status = "open"', fields: ['id'], etag: false },
      { block: '/children/1', kind: 'list', resource: 'workers', pageSize: 10, fields: ['id', 'name'], etag: false },
      { block: '/children/2', kind: 'aggregate', resource: 'task_claims', groupBy: ['status'], etag: false },
    ])
  })

  it("plans a tree that starts in a row of a read, as a page action's dialog does, the same as one that starts in none", () => {
    const tree = Page({ title: 'Task', children: RecordCard({ resource: 'tasks', recordKey: '1', children: [Field({ source: 'title' }), RelatedList({ reference: 'task_claims', target: 'task_id', children: RecordRepeater({ children: Field({ source: 'claimed_at' }) }) })] }) })
    const inRow = compileReadPlan(tree, { models, item: true })
    expect(inRow.problems).toEqual([])
    expect(inRow.plan.reads.map((read) => read.fields)).toEqual(plan(tree).plan.reads.map((read) => read.fields))
    expect(inRow.plan.reads[0]!.fields).toEqual(['id', 'title'])
  })

  it("reads the fields of a Progress's failed state, a Box marked current, a text line's condition and a ProgressSteps", () => {
    const card = (child: LayoutNode) => reads(Page({ title: 'Task', children: RecordCard({ resource: 'tasks', recordKey: '1', children: child }) }))[0]!.fields
    expect(card(Progress({ value: 'owner_id', failed: "status = 'failed'" }))).toEqual(['id', 'owner_id', 'status'])
    expect(card(Box({ current: "status = 'open'", children: Text({ children: 'x' }) }))).toEqual(['id', 'status'])
    expect(card(Card({ title: [{ when: "status = 'open'", text: 'Open' }, { text: 'Done' }], children: Text({ children: 'x' }) }))).toEqual(['id', 'status'])
    expect(card(ProgressSteps({ source: 'waits' }))).toEqual(['id', 'waits'])
    // What holds a form and its inputs, and what it leaves out, reads the record around it too
    const input = Input({ name: 'note', label: 'Note', disabled: "title = 'x'" })
    expect(card(Form({ call: 'move', submit: 'Move', submitDisabled: "status = 'open' OR @form.note = 'x'", children: input }))).toEqual(['id', 'status', 'title'])
    expect(card(Form({ call: 'move', submit: 'Move', body: { note: '{{@form.note}}' }, leaveOut: { note: 'owner_id = 1' }, children: Input({ name: 'note', label: 'Note' }) }))).toEqual(['id', 'owner_id'])
    // Another block's prop of such a name is text, whose fields are read as any text's
    expect(card(FunctionData({ name: 'moves', function: 'moves', failed: [{ text: 'Could not read the moves of {{title}}' }] }))).toEqual(['id', 'title'])
  })

  it("reads what a CardRow's rules read of each of its lines' records", () => {
    const tree = Page({ title: 'Tasks', children: CardRow({ resource: 'tasks', layout: 'list', rules: "status != 'waiting'", children: Field({ source: 'title' }) }) })
    expect(reads(tree)[0]!.fields).toEqual(['id', 'status', 'title'])
  })

  it('derives the fields each read draws in its scope, its key included', () => {
    const tree = Page({ title: 'Tasks', children: [openTasks(Field({ source: 'title' }), TextField({ source: 'status', emptyText: 'Owner {{owner_id}}' }))] })
    expect(reads(tree)[0]!.fields).toEqual(['id', 'owner_id', 'status', 'title'])
  })

  it('ties a RelatedList under a list to it with related() and reads perPage per record', () => {
    const tree = Page({ title: 'Tasks', children: [openTasks(RelatedList({ reference: 'task_claims', target: 'task_id', perPage: 5, children: RecordRepeater({ children: Field({ source: 'claimed_at' }) }) }))] })
    expect(reads(tree)[1]).toEqual({
      block: '/children/0/children/0',
      kind: 'list',
      resource: 'task_claims',
      filter: taskClaims,
      orderBy: 'id desc',
      pageSize: 50,
      limitPer: { field: 'task_id', count: 5 },
      split: { field: 'task_id', source: 'this.id', parent: '/children/0' },
      fields: ['claimed_at', 'id', 'task_id'],
      etag: false,
    })
  })

  it('reads every record with no page anywhere when complete, as a document draws them all', () => {
    const tree = Page({ title: 'Tasks', children: [openTasks(RelatedList({ reference: 'task_claims', target: 'task_id', perPage: 5, children: RecordRepeater({ children: Field({ source: 'claimed_at' }) }) }))] })
    const [tasks, claims] = compileReadPlan(tree, { models, complete: true }).plan.reads
    expect(tasks).not.toHaveProperty('pageSize')
    expect(claims).toMatchObject({ kind: 'list', filter: `related(task_id, tasks.id, (status = "open"))` })
    expect(claims).not.toHaveProperty('pageSize')
    expect(claims).not.toHaveProperty('limitPer')
  })

  it('reads every record of a complete list of one per page, and of the list inside it', () => {
    const steps = RelatedList({ reference: 'claim_steps', target: 'claim_id', children: RecordRepeater({ children: Field({ source: 'name' }) }) })
    const claims = RelatedList({ reference: 'task_claims', target: 'task_id', perPage: 1, children: RecordRepeater({ children: steps }) })
    const plan = compileReadPlan(claims, { models, root: 'tasks', complete: true }).plan
    expect(plan.reads.map((read) => read.resource)).toEqual(['task_claims', 'claim_steps'])
    for (const read of plan.reads) expect(read).not.toHaveProperty('pageSize')
    expect(plan.reads[1]!.filter).not.toContain('limit')
  })

  it('nests related() two levels deep, reading all the middle records of the outer ones', () => {
    const steps = RelatedList({ reference: 'claim_steps', target: 'claim_id', children: RecordRepeater({ children: Field({ source: 'name' }) }) })
    const tree = Page({ title: 'Tasks', children: [openTasks(RelatedList({ reference: 'task_claims', target: 'task_id', perPage: 5, children: RecordRepeater({ children: steps }) }))] })
    expect(reads(tree)[2]!.filter).toBe(`related(claim_id, task_claims.id, ${taskClaims})`)
  })

  it('plans a LinkedRecord by the key a record holds and a LinkedRecords by its list of keys', () => {
    const tree = Page({ title: 'Tasks', children: [openTasks(LinkedRecord({ source: 'owner_id', reference: 'workers', children: Field({ source: 'name' }) }), LinkedRecords({ source: 'waits', reference: 'tasks', perPage: 3, children: RecordRepeater({ children: Field({ source: 'title' }) }) }))] })
    const [tasks, owner, waits] = reads(tree)
    expect(tasks!.fields).toEqual(['id', 'owner_id', 'waits'])
    expect(owner).toMatchObject({ resource: 'workers', filter: 'related(id, tasks.owner_id, (status = "open"), "id desc", 10)', pageSize: 10, fields: ['id', 'name'] })
    expect(owner!.limitPer).toBeUndefined()
    expect(waits).toMatchObject({ resource: 'tasks', filter: 'related(id, tasks.waits, (status = "open"), "id desc", 10)', orderBy: 'id desc', pageSize: 30 })
    expect([owner!.split, waits!.split]).toEqual([{ field: 'id', source: 'owner_id', parent: '/children/0' }, { field: 'id', source: 'waits', parent: '/children/0' }])
  })

  it('names the read a nested read splits on, and the path its value comes from', () => {
    const steps = RelatedList({ reference: 'claim_steps', target: 'claim_id', children: RecordRepeater({ children: Field({ source: 'name' }) }) })
    const tree = Page({ title: 'Tasks', children: [openTasks(RelatedList({ reference: 'task_claims', target: 'task_id', perPage: 5, children: RecordRepeater({ children: steps }) }))] })
    expect(reads(tree).map((read) => read.split)).toEqual([undefined, { field: 'task_id', source: 'this.id', parent: '/children/0' }, { field: 'claim_id', source: 'this.id', parent: '/children/0/children/0' }])
  })

  it("rewrites a field of the page's own record to related() on it by its key, and keeps the key a slot", () => {
    const tree = Page({ title: 'Task', children: [Table({ resource: 'projects', filter: 'id = {{@root.project_id}}' }), Table({ resource: 'task_claims', filter: 'task_id = {{@root.id}}' })] })
    const [project, claims] = reads(tree, 'tasks')
    expect(project!.filter).toBe('related(id, tasks.project_id, (id = {{@root.id}}))')
    expect(claims!.filter).toBe('task_id = {{@root.id}}')
  })

  it('keeps a page parameter a slot, as a value or as a duration', () => {
    const tree = Page({ title: 'Claims', children: [Table({ resource: 'task_claims', filter: "claimed_at >= now() - {{@params.window}} AND status = '{{@params.state}}'" })] })
    expect(reads(tree)[0]!.filter).toBe('claimed_at >= now() - {{@params.window}} AND status = "{{@params.state}}"')
  })

  it('plans a block under Show, whose condition only decides what is drawn', () => {
    const tree = Page({ title: 'Tasks', children: [Show({ when: 'workers.count > 0', children: Table({ resource: 'workers' }) })] })
    expect(reads(tree)).toEqual([
      { block: '/children/0/children/0', kind: 'list', resource: 'workers', pageSize: 10, etag: false },
      { block: '/children/0', part: 'condition', kind: 'count', resource: 'workers', fields: ['id'], etag: false },
    ])
  })

  it('counts under a repeat with one aggregate grouped by the field it splits on', () => {
    const tree = Page({ title: 'Tasks', children: [openTasks(Stat({ label: 'Claims', resource: 'task_claims', filter: 'task_id = {{id}}' }))] })
    expect(reads(tree)[1]).toEqual({ block: '/children/0/children/0', kind: 'aggregate', resource: 'task_claims', filter: taskClaims, groupBy: ['task_id'], pageSize: 10, split: { field: 'task_id', source: 'id', parent: '/children/0' }, etag: false })
  })

  it('reads the total of each record’s rows beside a Table under a repeat, grouped by the field it splits on', () => {
    const tree = Page({ title: 'Tasks', children: [openTasks(Table({ resource: 'task_claims', filter: 'task_id = {{id}}', columns: ['claimed_at'] }))] })
    expect(reads(tree)[2]).toEqual({ block: '/children/0/children/0', part: 'total', kind: 'aggregate', resource: 'task_claims', filter: taskClaims, groupBy: ['task_id'], pageSize: 10, split: { field: 'task_id', source: 'id', parent: '/children/0' }, etag: false })
  })

  it('reads a total for every key a JSON list of the records around it holds, more keys than records', () => {
    const tree = Page({ title: 'Tasks', children: [openTasks(Table({ resource: 'tasks', filter: 'id = {{waits}}', columns: ['title'] }))] })
    expect(reads(tree)[2]).toMatchObject({ part: 'total', kind: 'aggregate', groupBy: ['id'], pageSize: 500, split: { field: 'id', source: 'waits', parent: '/children/0' } })
  })

  it('reads the API’s largest page for a Table split on a JSON list of keys, each key’s first rows, and warns', () => {
    const tree = Page({ title: 'Tasks', children: [openTasks(Table({ resource: 'tasks', filter: 'id = {{waits}}', columns: ['title'] }))] })
    expect(reads(tree)[1]).toMatchObject({ kind: 'list', pageSize: 500, limitPer: { field: 'id', count: 10 }, split: { field: 'id', source: 'waits', parent: '/children/0' } })
    expect(plan(tree).warnings).toEqual(['<Table resource="tasks">: the JSON lists of keys of the 10 records around it may hold more than the 500 records one read holds at 10 each, so some may show fewer; lower its limit or the one around it'])
  })

  it('counts the rows of a RecordCards list inside one record beside its read', () => {
    const tree = Page({ title: 'Task', children: [RecordCard({ resource: 'tasks', recordKey: '7', children: RecordCards({ resource: 'task_claims', filter: 'task_id = {{id}}' }) })] })
    expect(reads(tree)[2]).toMatchObject({ block: '/children/0/children/0', part: 'total', kind: 'count', resource: 'task_claims', split: { field: 'task_id', source: 'id', parent: '/children/0' } })
  })

  it('asks for ETags only for a read whose records an Action changes, reading every field', () => {
    const tree = Page({ title: 'Tasks', children: [openTasks(Field({ source: 'title' }), Action({ name: 'close' })), Table({ resource: 'workers', columns: ['name'] })] })
    const [tasks, workers] = reads(tree)
    expect(tasks).toMatchObject({ etag: true })
    expect(tasks!.fields).toBeUndefined()
    expect(workers).toMatchObject({ etag: false, fields: ['id', 'name'] })
  })

  it('asks for ETags of a list an Action in it runs on, not of the record around the list', () => {
    const claims = RelatedList({ reference: 'task_claims', target: 'task_id', children: [Action({ name: 'approve' }), RecordRepeater({ children: Field({ source: 'claimed_at' }) })] })
    const [task, list] = reads(Page({ title: 'Task', children: [RecordCard({ resource: 'tasks', recordKey: '7', children: [Field({ source: 'title' }), claims] })] }))
    expect(task).toMatchObject({ etag: false })
    expect(list).toMatchObject({ resource: 'task_claims', etag: true })
  })

  it('plans a custom component that declares its reads, and lists one that does not outside the plan', () => {
    const Board = component<{ resource: string; filter: string; limit: number }>('Board', { reads: { resource: 'resource', filter: 'filter', limit: 'limit' } })
    const Clock = component('Clock')
    const tree = Page({ title: 'Home', children: [Board({ resource: 'tasks', filter: "status = 'open'", limit: 20 }), Clock({})] })
    expect(plan(tree).plan).toEqual({
      reads: [{ block: '/children/0', kind: 'list', resource: 'tasks', filter: 'status = "open"', pageSize: 20, etag: false }],
      outside: [{ block: '/children/1', type: 'Clock' }],
    })
  })

  it('reads as many records as one read holds for a custom component whose reads name no limit, whatever props it has', () => {
    const Board = component<{ resource: string; limit: number }>('Board', { reads: { resource: 'resource' } })
    expect(reads(Page({ title: 'Home', children: [Board({ resource: 'tasks', limit: 1 })] }))[0]!.pageSize).toBe(500)
  })

  it("takes no chosen row from a custom component's own select prop", () => {
    const Board = component<{ resource: string; select: string }>('Board', { reads: { resource: 'resource' } })
    expect(reads(Page({ title: 'Home', children: [Board({ resource: 'tasks', select: 'compact' })] })).map((read) => read.part)).toEqual([undefined])
  })

  it("plans each of a custom component's several reads as a part named by its resource prop, with the fields its props name", () => {
    const Network = component<{ nodes: string; edges: string; label: string; group: string; from: string; to: string }>('Network', {
      reads: [
        { resource: 'nodes', fields: ['label', 'group'] },
        { resource: 'edges', fields: ['from', 'to'] },
      ],
    })
    const tree = Page({ title: 'Map', children: [Network({ nodes: 'tasks', edges: 'task_claims', label: 'title', group: 'project_id', from: 'task_id', to: 'worker_id' })] })
    expect(plan(tree).plan).toEqual({
      reads: [
        { block: '/children/0', part: 'nodes', kind: 'list', resource: 'tasks', pageSize: 500, fields: ['id', 'project_id', 'title'], etag: false },
        { block: '/children/0', part: 'edges', kind: 'list', resource: 'task_claims', pageSize: 500, fields: ['id', 'task_id', 'worker_id'], etag: false },
      ],
      outside: [],
    })
  })

  it("reads every field of a composite key beside the fields a custom component's props name, a dotted one by its first name", () => {
    const Network = component<{ nodes: string; label: string }>('Network', { reads: [{ resource: 'nodes', fields: 'label' }] })
    const pinned = { ...models, pins: model('pins', [field('board_id', 'integer'), field('task_id', 'integer'), field('note', 'json')], { primaryKey: ['board_id', 'task_id'] }) }
    const tree = Page({ title: 'Map', children: [Network({ nodes: 'pins', label: 'note.text' })] })
    expect(compileReadPlan(tree, { models: pinned }).plan.reads[0]).toMatchObject({ part: 'nodes', fields: ['board_id', 'note', 'task_id'] })
  })

  it("reads the record a custom component's declared select chose by its key, and its children's fields there", () => {
    const Network = component<{ nodes: string; label: string; select: string }>('Network', { reads: [{ resource: 'nodes', fields: 'label', select: 'select' }] })
    const tree = Page({ title: 'Map', children: [Network({ nodes: 'tasks', label: 'title', select: 'task', children: Field({ source: 'status' }) })] })
    const planned = reads(tree)
    const own = planned.find((read) => read.part === 'nodes')
    const chosen = planned.find((read) => read.part === 'chosen')
    expect(own).toMatchObject({ part: 'nodes', fields: ['id', 'title'] })
    expect(chosen).toMatchObject({ block: '/children/0', part: 'chosen', resource: 'tasks', filter: 'id = {{@params.task}}', pageSize: 1, fields: ['id', 'status'] })
  })

  it('warns when the records around a nested list times its page are more than one read holds', () => {
    const steps = RelatedList({ reference: 'claim_steps', target: 'claim_id', children: RecordRepeater({ children: Field({ source: 'name' }) }) })
    const tree = Page({ title: 'Tasks', children: [openTasks(RelatedList({ reference: 'task_claims', target: 'task_id', perPage: 5, children: RecordRepeater({ children: steps }) }))] })
    const { plan: planned, warnings } = plan(tree)
    expect(planned.reads[2]).toMatchObject({ pageSize: 500, limitPer: { field: 'claim_id', count: 25 } })
    expect(warnings).toEqual(['<RelatedList reference="claim_steps">: 50 records around it × 25 each is more than the 500 records one read holds, so some may show fewer; lower its limit or the one around it'])
    expect(plan(Page({ title: 'Tasks', children: [openTasks(Field({ source: 'title' }))] })).warnings).toEqual([])
  })

  it('keeps a page parameter inside a longer key a slot', () => {
    const tree = Page({ title: 'Tasks', children: [RecordCard({ resource: 'workers', recordKey: 'w-{{@params.worker}}' })] })
    expect(reads(tree)[0]!.filter).toBe('id = "w-{{@params.worker}}"')
  })

  it("reads a RecordCard's one record by its key, and the record a Table's select chose by the address", () => {
    const tree = Page({ title: 'Tasks', children: [RecordCard({ resource: 'tasks', recordKey: '7', children: Field({ source: 'title' }) }), Table({ resource: 'workers', select: 'worker', children: Field({ source: 'name' }) })] })
    const [card, , chosen] = reads(tree)
    expect(card).toMatchObject({ filter: 'id = 7', pageSize: 1, fields: ['id', 'title'] })
    // Its key names its record whatever its filter says, as the record's own read does
    expect(reads(Page({ title: 'Task', children: [RecordCard({ resource: 'tasks', recordKey: '7', filter: "status = 'open'" })] }))[0]!.filter).toBe('id = 7')
    expect(chosen).toEqual({ block: '/children/1', part: 'chosen', kind: 'list', resource: 'workers', filter: 'id = {{@params.worker}}', pageSize: 1, fields: ['id', 'name'], etag: false })
  })
})

describe('elementAt', () => {
  it('finds the element a read names by its pointer', () => {
    const tree = Page({ title: 'Tasks', actions: [Action({ name: 'a' }), Action({ name: 'b' })], children: [openTasks(Field({ source: 'title' }))] })
    expect(elementAt(tree, '/children/0/children/0')?.props.source).toBe('title')
    expect(elementAt(tree, '/props/actions/1')?.props.name).toBe('b')
    expect(elementAt(tree, '/children/4')).toBeUndefined()
  })
})
