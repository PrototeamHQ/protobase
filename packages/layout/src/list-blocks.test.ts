import type { ResourceModel } from '@protobase/schema'
import { describe, expect, it } from 'vitest'
import { Field, Link, Page, RecordCard, Table } from './blocks'
import { blockSpecs } from './block-specs'
import { pageFindings } from './check-page'
import { structureProblems } from './check-structure'
import { FieldItems, RecordRepeater, LinkedRecords, LinkedRecord, RelatedList } from './list-blocks'
import type { LayoutNode } from './node'
import { prunePage } from './prune-page'
import { field, model, nested } from './testing/models'

// A task with its claims, each claim with its steps; a task lists its labels and the workers it is for as JSON.
const models: Record<string, ResourceModel> = {
  ...nested,
  tasks: model('tasks', [...Object.values(nested.tasks!.fields), field('labels', 'json'), field('worker_ids', 'json')]),
}
const input = { models, actions: () => new Set<string>() }
const page = (...children: LayoutNode[]) => ({ name: 'board', title: 'Board', tree: Page({ title: 'Board', children: RecordCard({ resource: 'tasks', children }) }) })
const findings = (...children: LayoutNode[]) => pageFindings(page(...children), input)

const claims = (...children: LayoutNode[]) => RelatedList({ reference: 'task_claims', target: 'task_id', children })

describe('list blocks', () => {
  it('declare which props name what they read', () => {
    expect(blockSpecs.RelatedList!.reads).toEqual({ resource: 'reference', filter: 'filter', sort: 'sort' })
    expect(blockSpecs.LinkedRecords!.reads).toEqual({ resource: 'reference', filter: 'filter', sort: 'sort' })
    expect(blockSpecs.LinkedRecord!.reads).toEqual({ resource: 'reference' })
    expect(blockSpecs.FieldItems!.reads).toBeUndefined()
    expect(blockSpecs.RecordRepeater!.reads).toBeUndefined()
  })

  it('check a two-level nested list through every record around it', () => {
    const steps = RelatedList({ reference: 'claim_steps', target: 'claim_id', perPage: 10, children: RecordRepeater({ children: [Field({ source: 'name' }), Field({ source: '../claimed_at' }), Field({ source: 'title' })] }) })
    expect(findings(claims(RecordRepeater({ children: [Field({ source: 'claimed_at' }), steps] })))).toEqual({ problems: [], warnings: [] })
  })

  it('take a sort list and a filter as AIP text or the builder, and refuse the object forms', () => {
    const block = (props: Record<string, unknown>) => RelatedList({ reference: 'task_claims', target: 'task_id', ...props })
    expect(findings(block({ sort: ['claimed_at desc'], filter: "status = 'open' OR status = 'held'" })).problems).toEqual([])
    expect(block({ filter: (f: any) => f.status.eq('open') }).props.filter).toBe('status = "open"')
    expect(() => block({ sort: { field: 'claimed_at', order: 'DESC' } })).toThrow(/sort> takes a list of fields/)
    expect(() => block({ sort: 'claimed_at desc' })).toThrow(/sort> takes a list of fields/)
    expect(() => block({ filter: { status: 'open' } })).toThrow(/filter> is an object/)
  })

  it('read at most the API’s largest page, and sort by a key that sorts unless told otherwise', () => {
    expect(findings(RelatedList({ reference: 'task_claims', target: 'task_id', perPage: 600 })).problems[0]).toContain('perPage: at most 500')
    const unsorted = { ...models, task_claims: { ...models.task_claims!, fields: { ...models.task_claims!.fields, id: { ...models.task_claims!.fields.id!, sortable: false } } } }
    const tree = page(RelatedList({ reference: 'task_claims', target: 'task_id' }))
    expect(pageFindings(tree, { ...input, models: unsorted }).problems[0]).toContain('sort:')
    expect(pageFindings(page(RelatedList({ reference: 'task_claims', target: 'task_id', sort: ['claimed_at'] })), { ...input, models: unsorted }).problems).toEqual([])
  })

  it('name a target that is no field of the resource it reads', () => {
    expect(findings(RelatedList({ reference: 'task_claims', target: 'task' })).problems).toEqual([
      '<Page> › <RecordCard resource="tasks"> › <RelatedList reference="task_claims">: target: "task" is no field of task_claims',
    ])
  })

  it('read their source from a record around them, by default its id', () => {
    const tree = Page({ title: 'Board', children: RelatedList({ reference: 'task_claims', target: 'task_id' }) })
    expect(structureProblems(tree)).toEqual(['<Page> › <RelatedList reference="task_claims">: reads its "source" from a record: put it inside a RecordCard, a CardRow or a RecordRepeater'])
    expect(findings(RelatedList({ reference: 'task_claims', target: 'task_id', source: 'titel' })).problems[0]).toContain('"titel" is no field of tasks; did you mean title?')
  })

  it('refuse a filter that would make the list wait twice for the record around it', () => {
    const tree = claims(RecordRepeater({ children: RelatedList({ reference: 'claim_steps', target: 'claim_id', filter: 'name = {{../title}}' }) }))
    expect(findings(tree).problems[0]).toContain('is a second per-row condition')
  })

  it('draw a RecordRepeater and a Table without resource only in a list', () => {
    const tree = Page({ title: 'Board', children: [RecordRepeater({ children: 'x' }), Table({})] })
    expect(structureProblems(tree)).toEqual([
      '<Page> › <RecordRepeater>: draws the list around it: put it inside a RelatedList, LinkedRecords or FieldItems',
      '<Page> › <Table>: "resource" is required, or put it inside a RelatedList, LinkedRecords or FieldItems to draw that list',
    ])
  })

  it('check a Table in a list against the list’s resource, and leave its read to the list', () => {
    expect(findings(claims(Table({ columns: ['claimed_at', 'nope'] }))).problems).toEqual([
      '<Page> › <RecordCard resource="tasks"> › <RelatedList reference="task_claims"> › <Table>: unknown column "nope" on task_claims',
    ])
    expect(structureProblems(page(claims(Table({ limit: 5 }))).tree)[0]).toContain('"limit" is the list\'s around it')
  })

  it('read a FieldItems’s text items as this, and its object items by key', () => {
    const tree = FieldItems({ source: 'labels', children: RecordRepeater({ children: [Field({ source: 'this' }), Field({ source: 'colour' }), Field({ source: 'title' })] }) })
    expect(findings(tree)).toEqual({
      problems: [],
      warnings: ['<Page> › <RecordCard resource="tasks"> › <FieldItems source="labels"> › <RecordRepeater> › <Field source="title">: "title" resolves to tasks; write this.title for an item\'s, if it has one'],
    })
    expect(findings(FieldItems({ source: 'title' })).problems).toEqual(['<Page> › <RecordCard resource="tasks"> › <FieldItems source="title">: source: "title" is a text field; it must be a JSON list'])
  })

  it('refuse an item of a FieldItems as a read’s value', () => {
    const tree = FieldItems({ source: 'labels', children: RecordRepeater({ children: RelatedList({ reference: 'task_claims', target: 'status', source: 'this' }) }) })
    expect(findings(tree).problems[0]).toContain('is no stored field of a record, so a read cannot take it')
  })

  it('read a LinkedRecords from a JSON list of keys', () => {
    expect(findings(LinkedRecords({ source: 'worker_ids', reference: 'workers' })).problems).toEqual([])
    expect(findings(LinkedRecords({ source: 'title', reference: 'workers' })).problems).toEqual([
      '<Page> › <RecordCard resource="tasks"> › <LinkedRecords reference="workers" source="title">: source: "title" is a text field; it must be a JSON list of workers\'s keys',
    ])
  })

  it('check a LinkedRecord’s relation, and the names inside it against its record', () => {
    const claim = (...children: LayoutNode[]) => claims(RecordRepeater({ children }))
    expect(findings(claim(LinkedRecord({ source: 'worker', reference: 'workers', children: Field({ source: 'name' }) }))).problems).toEqual([])
    expect(findings(claim(LinkedRecord({ source: 'worker', reference: 'tasks' }))).problems).toEqual([
      '<Page> › <RecordCard resource="tasks"> › <RelatedList reference="task_claims"> › <RecordRepeater> › <LinkedRecord reference="tasks" source="worker">: source: "worker" points at workers, not tasks',
    ])
  })

  it('count a LinkedRecord as a link in a Link, unless its link is false', () => {
    const inLink = (link?: false) => page(Link({ to: { kind: 'record', resource: 'tasks', key: '{{id}}' }, children: LinkedRecord({ source: 'worker', reference: 'workers', link }) })).tree
    expect(structureProblems(inLink())).toEqual(['<Page> › <RecordCard resource="tasks"> › <Link>: holds another link at <LinkedRecord reference="workers" source="worker">; a link cannot contain a link'])
    expect(structureProblems(inLink(false))).toEqual([])
  })

  it('leave out a list the caller cannot read, with what it holds', () => {
    const access = (hidden: string[]) => ({
      models: Object.fromEntries(Object.entries(models).filter(([name]) => !hidden.includes(name))),
      permissions: {},
      actions: () => new Set<string>(),
    })
    const tree = page(claims(RecordRepeater({ children: Field({ source: 'claimed_at' }) })), Field({ source: 'title' }))
    expect(JSON.stringify(prunePage(tree, [], access([]))?.tree)).toContain('RelatedList')
    expect(JSON.stringify(prunePage(tree, [], access(['task_claims']))?.tree)).not.toContain('RelatedList')
  })
})
