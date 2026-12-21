import { describe, expect, it } from 'vitest'
import { Field, ReferenceArrayField, ReferenceManyField, RecordsIterator, Show, Stat } from './index'
import { batchCount, batchFilter, batchRows, batchValues, cardListLimit, countTie, pageBatches } from './card-batches'
import { cardTreeFields, cardTreeFindings } from './card-tree'
import { Column, Text } from './elements'
import { field, model } from './testing/models'

// Tasks on cards, each with its latest claims, the labels its JSON list names, and a count of its open claims

const models = {
  tasks: model('tasks', [field('id', 'integer', { readOnly: true }), field('title', 'text'), field('label_ids', 'json')]),
  claims: model('claims', [field('id', 'integer', { readOnly: true }), field('task_id', 'integer', { filterable: true }), field('who', 'text'), field('open', 'boolean', { filterable: true })]),
  labels: model('labels', [field('id', 'integer', { readOnly: true }), field('name', 'text')]),
}
const input = { models, actions: () => new Set<string>() }

const claims = ReferenceManyField({ reference: 'claims', target: 'task_id', perPage: 3, sort: ['id desc'], children: RecordsIterator({ children: Field({ source: 'who' }) }) })
const labels = ReferenceArrayField({ reference: 'labels', source: 'label_ids', perPage: 5, children: RecordsIterator({ children: Text({ children: '{{name}}' }) }) })
const open = Stat({ label: 'Open', resource: 'claims', filter: 'task_id = {{id}} AND open = true' })
const tree = Column({ children: [Field({ source: 'title' }), claims, Show({ when: "title != ''", children: labels }), open] })

describe('pageBatches', () => {
  it("reads each list and count of a card once for its page, by its place in the tree, with the fields its children draw", () => {
    expect(pageBatches(tree, models)).toEqual([
      { kind: 'many', block: '/children/1', resource: 'claims', by: 'task_id', source: 'id', orderBy: 'id desc', perPage: 3, fields: ['id', 'task_id', 'who'] },
      { kind: 'array', block: '/children/2/children/0', resource: 'labels', by: 'id', source: 'label_ids', orderBy: 'id desc', perPage: 5, fields: ['id', 'name'] },
      { kind: 'count', block: '/children/3', resource: 'claims', by: 'task_id', source: 'id', filter: 'open = true' },
    ])
  })

  it('reads the page in one filter of its values, and gives each record its own rows or count', () => {
    const [many, array, count] = pageBatches(tree, models) as [never, never, never]
    const page = [{ id: 1, label_ids: [7, 8] }, { id: 2, label_ids: [8] }, { id: 3, label_ids: [] }]
    expect(batchFilter(many, batchValues(many, page))).toBe('in(task_id, 1, 2, 3)')
    expect(batchFilter(array, batchValues(array, page))).toBe('in(id, 7, 8)')
    expect(batchFilter(count, batchValues(count, page))).toBe('(in(task_id, 1, 2, 3)) AND (open = true)')
    expect(batchFilter(many, [])).toBeUndefined()
    const rows = [{ id: 10, task_id: 1 }, { id: 9, task_id: 2 }, { id: 8, task_id: 1 }]
    expect(batchRows(many, page[0]!, rows)).toEqual([rows[0], rows[2]])
    expect(batchRows(array, page[1]!, [{ id: 8, name: 'b' }, { id: 7, name: 'a' }])).toEqual([{ id: 8, name: 'b' }])
    expect(batchCount(count, page[1]!, [{ value: 2, count: 4 }])).toBe(4)
    expect(batchCount(count, page[2]!, [{ value: 2, count: 4 }])).toBe(0)
  })
})

describe('a card with lists and counts', () => {
  it('is taken, and its list read selects the fields its lists are tied by', () => {
    expect(cardTreeFindings(tree, 'tasks', input)).toEqual({ problems: [], warnings: [] })
    expect(cardTreeFields(tree, models.tasks)).toEqual(expect.arrayContaining(['title', 'id', 'label_ids']))
  })

  it('refuses a list without a small enough page, with pages of its own, inside another list, and a count not tied to the card', () => {
    const problems = (node: Parameters<typeof cardTreeFindings>[0]) => cardTreeFindings(node, 'tasks', input).problems
    expect(problems(ReferenceManyField({ reference: 'claims', target: 'task_id' }))).toEqual([`<ReferenceManyField reference="claims">: a list in a card names its perPage, at most ${cardListLimit}, so a page of 40 cards reads it in one page of the API`])
    expect(problems(ReferenceManyField({ reference: 'claims', target: 'task_id', perPage: 3, pagination: 'more' }))[0]).toContain('reads no further page of its own')
    expect(problems(ReferenceManyField({ reference: 'claims', target: 'task_id', perPage: 3, children: RecordsIterator({ children: ReferenceManyField({ reference: 'claims', target: 'task_id', perPage: 3 }) }) }))[0]).toContain('sits in no other list')
    expect(problems(Stat({ label: 'All', resource: 'claims' }))[0]).toContain('counts the records tied to the card')
  })
})

describe('countTie', () => {
  it('finds the one tie to a field of the record, and refuses another slot', () => {
    expect(countTie('task_id = {{id}}')).toEqual({ by: 'task_id', source: 'id' })
    expect(countTie('task_id = {{../id}}')).toBeUndefined()
    expect(countTie('task_id = {{id}} AND who = {{title}}')).toBeUndefined()
    expect(countTie('open = true')).toBeUndefined()
  })
})

describe('what a page does not batch', () => {
  const dated = { ...models, claims: model('claims', [field('id', 'integer', { readOnly: true }), field('task_id', 'integer', { filterable: true }), field('due_on', 'date', { filterable: true })]) }
  it('leaves a list tied to a record further out, and a count by a date, to read by themselves', () => {
    expect(pageBatches(ReferenceManyField({ reference: 'claims', target: 'task_id', source: '../id', perPage: 3, children: RecordsIterator({ children: Field({ source: 'id' }) }) }), models)).toEqual([])
    expect(pageBatches(Stat({ label: 'Due', resource: 'claims', filter: 'due_on = {{title}}' }), dated)).toEqual([])
  })

  it('refuses a count by a date in a card, which a page counts once for its cards', () => {
    expect(cardTreeFindings(Column({ children: [Stat({ label: 'Due', resource: 'claims', filter: 'due_on = {{title}}' })] }), 'tasks', { ...input, models: dated }).problems).toEqual([
      '<Column> › <Stat resource="claims">: a <Stat> in a card counts once for its page of cards, grouped by its tie, and "due_on" is a date or a time, which a count groups by period',
    ])
  })
})

