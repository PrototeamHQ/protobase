import { describe, expect, it } from 'vitest'
import { Action, Card, Field, Page, Show, Tab, Table, Tabs, Thread } from './blocks'
import { Text } from './elements'
import { EditField } from './create-page'
import { customElement as component } from './testing/custom-element'
import { SelectInput } from './page-params'
import { RecordRepeater, RelatedList } from './list-blocks'
import { pruneRecordBlocks, recordBlocksFindings } from './record-blocks'
import { field, model, nested } from './testing/models'

// A task's record page holding block trees: its claims, its notes, and the project and owner its fields point at

const models = {
  ...nested,
  tasks: model('tasks', [field('id', 'integer', { readOnly: true }), field('title', 'text'), field('status', 'text'), field('owner_id', 'integer')]),
  owners: model('owners', [field('id', 'integer', { readOnly: true }), field('name', 'text')]),
  task_notes: model('task_notes', [field('id', 'integer', { readOnly: true }), field('task_id', 'integer'), field('noted_at', 'timestamp'), field('body', 'text')]),
  task_calls: model('task_calls', [field('id', 'integer', { readOnly: true }), field('task_id', 'integer'), field('tool', 'text'), field('called_at', 'timestamp'), field('state', 'text')]),
}

const input = { models, actions: (resource: string) => new Set(resource === 'tasks' ? ['close'] : []) }
const findings = (tree: Parameters<typeof recordBlocksFindings>[0]) => recordBlocksFindings(tree, 'tasks', input)
const notes = (filter: string) => Thread({ resource: 'task_notes', filter, time: 'noted_at', text: 'body' })

describe('recordBlocksFindings', () => {
  it("reads the page's record as @root, and as the record a bare name reaches last", () => {
    const tree = Card({ title: '{{@root.title}}', children: [Field({ source: 'status' }), Show({ when: "status = 'open'", children: Action({ name: 'close' }) }), notes('task_id = {{@root.id}}')] })
    expect(findings(tree)).toEqual({ problems: [], warnings: [] })
  })

  it("takes the page record's key in a thread's tool calls filter", () => {
    const calls = { resource: 'task_calls', filter: 'task_id = {{@root.id}}', name: 'tool', time: 'called_at', status: 'state' }
    expect(findings(Thread({ resource: 'task_notes', filter: 'task_id = {{@root.id}}', time: 'noted_at', text: 'body', calls })).problems).toEqual([])
  })

  it("resolves a thread's tool calls filter through the records around it, as its own filter", () => {
    const calls = { resource: 'task_calls', filter: 'task_id = {{@root.no_such_field}}', name: 'tool', time: 'called_at', status: 'state' }
    const thread = '<Thread resource="task_notes">'
    const problem = '"@root.no_such_field": "no_such_field" is no field of tasks (@root)'
    expect(findings(notes('task_id = {{@root.no_such_field}}')).problems).toEqual([expect.stringContaining(`${thread}: filter: ${problem}`)])
    expect(findings(Thread({ resource: 'task_notes', filter: 'task_id = {{@root.id}}', time: 'noted_at', text: 'body', calls })).problems).toEqual([expect.stringContaining(`${thread}: calls: filter: ${problem}`)])
  })

  it('fails on a typo, naming the root resource and the closest field', () => {
    expect(findings(Card({ title: '{{@root.titel}}' })).problems).toEqual(['<Card>: title: "@root.titel": "titel" is no field of tasks (@root); did you mean title?'])
    expect(findings(Field({ source: 'titel' })).problems).toEqual(['<Field source="titel">: "titel" is no field of tasks (@root); did you mean title?'])
  })

  it('warns of a name a nearer record shadows, saying how to reach the page record', () => {
    const tree = RelatedList({ reference: 'task_claims', target: 'task_id', children: RecordRepeater({ children: Field({ source: 'status' }) }) })
    expect(findings(tree).warnings).toEqual(['<RelatedList reference="task_claims"> › <RecordRepeater> › <Field source="status">: "status" resolves to task_claims; write ../status or @root.status for the one of tasks (@root)'])
  })

  it('refuses a block or custom component that chooses a row into the address', () => {
    const Network = component<{ nodes: string; chosen: string }>('Network', { reads: { resource: 'nodes', select: 'chosen' } })
    expect(findings(Card({ children: [Table({ resource: 'owners', select: 'owner' }), Network({ nodes: 'owners', chosen: 'owner' })] })).problems).toEqual([
      `<Card> › <Table resource="owners">: <Table> chooses a row into the page's own address with "select", and a record page's address is the record's`,
      `<Card> › <Network>: <Network> chooses a row into the page's own address with "select", and a record page's address is the record's`,
    ])
  })

  it('refuses a Page, page parameters and tabs of its own', () => {
    expect(findings(Page({ title: 'Task' })).problems).toEqual(["<Page>: <Page> is a composed page of its own; a record page's tree is the blocks inside one"])
    expect(findings(Card({ children: SelectInput({ source: 'window', choices: [{ id: '1h', name: 'Hour' }] }) })).problems).toEqual([
      `<Card> › <SelectInput source="window">: <SelectInput> sets the page's own address, and a record page's address is the record's; use l.tab for tabs`,
    ])
  })
})

describe('a field edited in place', () => {
  it('edits a field of the record around it, the nearest one', () => {
    const notesWithEdits = RelatedList({ reference: 'task_notes', target: 'task_id', children: RecordRepeater({ children: EditField({ source: 'body' }) }) })
    expect(findings(Card({ children: [EditField({ source: 'title' }), notesWithEdits] })).problems).toEqual([])
  })

  it('refuses a field the record around it does not have, one that is read-only, and a control that does not fit', () => {
    expect(findings(Card({ children: [EditField({ source: 'nope' }), EditField({ source: 'id' }), EditField({ source: 'title', control: 'segmented' })] })).problems).toEqual([
      '<Card> › <EditField source="nope">: "nope" is no field of tasks, the record around it',
      '<Card> › <EditField source="id">: "id" is read-only on tasks, so it cannot be edited in place',
      expect.stringMatching(/^<Card> › <EditField source="title">: .*segmented/),
    ])
  })

  it('goes for a caller who cannot read its field', () => {
    const access = { models: { ...models, tasks: { ...models.tasks, fields: { id: models.tasks.fields.id!, title: models.tasks.fields.title! } } }, permissions: {}, actions: input.actions }
    expect(pruneRecordBlocks(Card({ children: [EditField({ source: 'title' }), EditField({ source: 'status' })] }), 'tasks', access)!.tree.children).toHaveLength(1)
  })
})

describe("a record page tree's own actions", () => {
  it("are the record's there, beside its view's, and nowhere else", () => {
    const tree = Card({ children: [Action({ name: 'cancel_plan' }), Action({ name: 'close' })] })
    expect(recordBlocksFindings(tree, 'tasks', input, { own: ['cancel_plan'] }).problems).toEqual([])
    expect(findings(tree).problems).toEqual(['<Card> › <Action name="cancel_plan">: no action "cancel_plan" on tasks; declare it with view(\'tasks\').actions(...)'])
  })

  it("stay for a caller who gets them, and go with the Actions placing them for one who does not", () => {
    const tree = Card({ children: [Action({ name: 'cancel_plan' }), Text({ children: 'Plan' })] })
    const access = { models, permissions: {}, actions: input.actions }
    expect(pruneRecordBlocks(tree, 'tasks', access, ['cancel_plan'])!.tree.children).toHaveLength(2)
    expect(pruneRecordBlocks(tree, 'tasks', access)!.tree.children).toHaveLength(1)
  })
})

describe('tabs in a record page\'s tree', () => {
  const tabs = (param?: string) => Tabs({ ...(param !== undefined && { param }), children: [Tab({ name: 'notes', label: 'Notes', children: Text({ children: 'Notes' }) }), Tab({ name: 'history', label: 'History', children: Text({ children: 'History' }) })] })

  it("keep their tab in the parameter of the record's address they name", () => {
    expect(findings(Card({ children: tabs('view') })).problems).toEqual([])
  })

  it('refuse tabs without a parameter, one the address takes, or one another Tabs keeps its tab in', () => {
    expect(findings(Card({ children: tabs() })).problems).toEqual(["<Card> › <Tabs>: <Tabs> on a record page names the parameter of the record's address its tab is in, such as param=\"view\", or use l.tab for the page's own tabs"])
    expect(findings(Card({ children: tabs('tab') })).problems).toEqual(['<Card> › <Tabs>: "param" "tab" is a word of the record\'s own address; name another, such as branch'])
    expect(findings(Card({ children: [tabs('view'), tabs('view')] })).problems).toEqual(['<Card> › <Tabs>: another <Tabs> keeps its tab in "view"'])
  })
})

describe('pruneRecordBlocks', () => {
  const access = (hidden: string[] = []) => ({
    models: { ...models, task_notes: { ...models.task_notes, fields: Object.fromEntries(Object.entries(models.task_notes.fields).filter(([name]) => !hidden.includes(name))) } },
    permissions: {},
    actions: input.actions,
  })

  it("plans the tree's reads with the page record's key from the address, never reading the record first", () => {
    const tree = Card({ children: [notes('task_id = {{@root.id}}'), Table({ resource: 'owners', filter: 'id = {{@root.owner_id}}', columns: ['name'] })] })
    const { reads } = pruneRecordBlocks(tree, 'tasks', access())!
    expect(reads.reads.map((read) => [read.resource, read.filter])).toEqual([
      ['task_notes', 'task_id = {{@root.id}}'],
      ['owners', 'related(id, tasks.owner_id, (id = {{@root.id}}))'],
    ])
  })

  it('leaves out what the caller cannot read, and the whole tree when nothing is left', () => {
    expect(pruneRecordBlocks(notes('task_id = {{@root.id}}'), 'tasks', access(['body']))).toBeUndefined()
    const kept = pruneRecordBlocks(Card({ children: [Field({ source: 'title' }), notes('task_id = {{@root.id}}')] }), 'tasks', access(['body']))!
    expect(kept.tree.children.map((child) => typeof child !== 'string' && child.type)).toEqual(['Field'])
  })
})
