import { describe, expect, it } from 'vitest'
import { CardRow, Field, Page, RecordCard, RecordRepeater, RelatedList, Stat, Table, page } from '@protobase/layout'
import { customElement as component } from '../../../../test-support/custom-element'
import type { TableIndexes } from '@protobase/query'
import { f, resource } from '@protobase/schema'
import { indexIssues } from './index-issues'
import { pageShapes, unplannedBlocks } from './page-shapes'

const tasks = resource('tasks')
  .table('tasks')
  .fields({ id: f.integer().readOnly().filterable().sortable(), status: f.text().filterable(), title: f.text() })
  .primaryKey((r) => r.id)

const claims = resource('task_claims')
  .table('task_claims')
  .fields({ id: f.integer().readOnly().filterable().sortable(), task_id: f.integer().filterable(), claimed_at: f.timestamp().sortable() })
  .primaryKey((r) => r.id)

const models = { tasks: tasks.toModel(), task_claims: claims.toModel() }

const Clock = component('Clock')

const board = page(
  'board',
  Page({
    title: 'Board',
    children: [
      CardRow({
        title: 'Open',
        resource: 'tasks',
        filter: "status = 'open'",
        children: RelatedList({ reference: 'task_claims', target: 'task_id', sort: ['claimed_at desc'], perPage: 3, children: RecordRepeater({ children: Field({ source: 'claimed_at' }) }) }),
      }),
      Clock({}),
    ],
  }),
).toModel()

const btree = (name: string, ...columns: string[]) => ({ name, method: 'btree', partial: false, keys: columns.map((column) => ({ column, definition: column, opclass: 'int4_ops' })) })

describe('pageShapes', () => {
  const shapes = pageShapes(board, models, [])

  it("reads a nested list as its plan does, and the records its related() term ties it to with the outer list's own filter", () => {
    expect(shapes.map(({ resource, request, from }) => ({ resource, request, from }))).toEqual([
      { resource: 'tasks', request: 'GET /tasks?filter=status = "open"', from: 'page "board", <CardRow "Open">' },
      {
        resource: 'task_claims',
        request: 'GET /task_claims?filter=related(task_id, tasks.id, (status = "open"), "", 12)&order_by=claimed_at desc&limit_per=task_id:3',
        from: 'page "board", <RelatedList>',
      },
      { resource: 'tasks', request: 'GET /tasks?filter=status = "open"', from: 'page "board", <RelatedList> related tasks.id' },
    ])
  })

  it('reports the missing index of a nested read, and of the outer read it carries', () => {
    const none: TableIndexes = { kind: 'table', indexes: [btree('tasks_pkey', 'id')] }
    const claimed = indexIssues(models.task_claims, { kind: 'table', indexes: [btree('task_claims_pkey', 'id')] }, shapes)
    expect(claimed.map((issue) => issue.suggestion)).toEqual(['create index on "task_claims" ("task_id", "claimed_at");'])
    expect(claimed[0]!.message).toContain('page "board", <RelatedList>')
    expect(indexIssues(models.tasks, none, shapes)[0]!.message).toContain('page "board", <RelatedList> related tasks.id')
  })

  it("judges a block's own related() term, and reports the missing index of the records it reads", () => {
    const idle = "NOT related(id, task_claims.task_id, (claimed_at > now() - 7d))"
    const claimed = { ...models.task_claims, fields: { ...models.task_claims.fields, claimed_at: { ...models.task_claims.fields.claimed_at!, filterable: true } } }
    const tree = Page({ title: 'Idle', children: [Stat({ label: 'Idle', resource: 'tasks', filter: idle }), Table({ title: 'Idle', resource: 'tasks', filter: idle })] })
    const shapes = pageShapes({ name: 'idle', title: 'Idle', tree }, { ...models, task_claims: claimed }, [])
    expect(shapes.map(({ resource, from }) => [resource, from])).toEqual([
      ['tasks', 'page "idle", <Stat "Idle">'],
      ['task_claims', 'page "idle", <Stat "Idle"> related task_claims.task_id'],
      ['tasks', 'page "idle", <Table "Idle">'],
      ['task_claims', 'page "idle", <Table "Idle"> related task_claims.task_id'],
    ])
    const [issue] = indexIssues(claimed, { kind: 'table', indexes: [btree('task_claims_pkey', 'id')] }, shapes)
    expect(issue!.message).toContain('page "idle", <Stat "Idle"> related task_claims.task_id')
  })

  it('judges a filter whose page parameter fills an enum, number or timestamp field by a value that field takes', () => {
    const typed = resource('typed')
      .table('typed')
      .fields({ id: f.integer().readOnly().filterable().sortable(), state: f.enum(['open', 'done']).filterable(), at: f.timestamp().filterable() })
      .primaryKey((r) => r.id)
      .toModel()
    const tree = Page({ title: 'Typed', children: [CardRow({ resource: 'typed', filter: "state = '{{@params.state}}' AND id = {{@params.id}} AND at >= '{{@params.since}}'" })] })
    const shapes = pageShapes({ name: 'typed', title: 'Typed', tree }, { typed }, [])
    expect(shapes[0]!.query.filter).toMatchObject({ kind: 'and' })
  })

  it('reads a slot inside a longer text value, and a slot of a field named by its alias', () => {
    const keyed = resource('keyed')
      .table('keyed')
      .fields({ id: f.text().filterable().sortable(), state: f.enum(['open', 'done']).filterable().alias('status') })
      .primaryKey((r) => r.id)
      .toModel()
    const tree = Page({ title: 'Keyed', children: [RecordCard({ resource: 'keyed', recordKey: 'w_{{@params.worker}}' }), CardRow({ resource: 'keyed', filter: "status = '{{@params.state}}'" })] })
    const shapes = pageShapes({ name: 'keyed', title: 'Keyed', tree }, { keyed }, [])
    expect(shapes.map((shape) => shape.request)).toEqual(['GET /keyed?filter=id = "w_{{@params.worker}}"', 'GET /keyed?filter=status = "{{@params.state}}"'])
  })

  it('lists a custom component without reads as outside the plan', () => {
    expect(unplannedBlocks(board, models)).toEqual(['page "board", <Clock>'])
  })
})
