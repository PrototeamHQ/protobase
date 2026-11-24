import { describe, expect, it } from 'vitest'
import { Page, Table } from './blocks'
import { pageProblems } from './check-page'
import type { LayoutNode } from './node'
import { expandedRows, treeFields, treeProblems, treeRows } from './table-tree'
import { field, model } from './testing/models'

type Row = { id: number; parent_id: number | null; title: string }

const tasks = (...rows: Array<[id: number, parent: number | null]>): Row[] => rows.map(([id, parent]) => ({ id, parent_id: parent, title: `T${id}` }))
const nest = (rows: Row[]) => treeRows(rows, (row) => row.id, (row) => row.parent_id).map(({ row, depth, children }) => `${'  '.repeat(depth)}${row.title}${children > 0 ? ` (${children})` : ''}`)

describe('treeRows', () => {
  it('nests each row under its parent, depth first, siblings in the order they came', () => {
    expect(nest(tasks([1, null], [3, 1], [2, 1], [4, 3], [5, null]))).toEqual(['T1 (2)', '  T3 (1)', '    T4', '  T2', 'T5'])
  })

  it('makes a row whose parent is not among the rows a root', () => {
    expect(nest(tasks([2, 9], [3, 2], [4, null]))).toEqual(['T2 (1)', '  T3', 'T4'])
  })

  it('stops a cycle where it closes, starting at its first row', () => {
    expect(nest(tasks([1, 3], [2, 1], [3, 2], [4, null]))).toEqual(['T4', 'T1 (1)', '  T2 (1)', '    T3'])
    expect(nest(tasks([1, 1]))).toEqual(['T1'])
  })

  it('shows the rows hanging off a cycle under it', () => {
    expect(nest(tasks([1, 2], [2, 1], [3, 2]))).toEqual(['T1 (1)', '  T2 (1)', '    T3'])
  })

  it('compares keys as text and a labelled relation by its id', () => {
    const rows = [{ key: 7 }, { key: 8, parent: { id: '7', name: 'Seven' } }]
    expect(treeRows(rows, (row) => row.key, (row) => row.parent).map(({ depth }) => depth)).toEqual([0, 1])
  })
})

describe('expandedRows', () => {
  it('leaves out what sits under a collapsed row, however deep', () => {
    const tree = treeRows(tasks([1, null], [2, 1], [3, 2], [4, 1], [5, null]), (row) => row.id, (row) => row.parent_id)
    expect(expandedRows(tree, (row) => row.id, new Set(['2'])).map(({ row }) => row.title)).toEqual(['T1', 'T2', 'T4', 'T5'])
    expect(expandedRows(tree, (row) => row.id, new Set(['1'])).map(({ row }) => row.title)).toEqual(['T1', 'T5'])
  })
})

const links = model('links', [field('objective_id', 'integer'), field('task_id', 'integer'), field('first_parent', 'integer')], { primaryKey: ['objective_id', 'task_id'] })
const items = model('items', [field('id', 'integer'), field('parent_id', 'integer'), field('title', 'text')])

describe('treeFields', () => {
  it("reads a row's parent by its key, or the field parentKey names", () => {
    expect(treeFields({ parent: 'parent_id' }, items)).toEqual({ parent: 'parent_id', key: 'id' })
    expect(treeFields({ parent: 'first_parent', parentKey: 'task_id' }, links)).toEqual({ parent: 'first_parent', key: 'task_id' })
    expect(treeFields({}, items)).toBeUndefined()
  })
})

describe('treeProblems', () => {
  it('names the fields the resource does not have and a key of several fields', () => {
    expect(treeProblems({ parent: 'parent_id' }, items)).toEqual([])
    expect(treeProblems({ parent: 'parnet_id', parentKey: 'nope' }, items)).toEqual(['parent: unknown field "parnet_id" on items', 'parentKey: unknown field "nope" on items'])
    expect(treeProblems({ parent: 'first_parent' }, links)).toEqual([`parentKey: links's key has several fields (objective_id, task_id); name the one "parent" holds, such as parentKey: 'task_id'`])
    expect(treeProblems({ parentKey: 'id' }, items)).toEqual([`"parentKey" names what a row's "parent" holds; set "parent" too, or leave it out`])
  })

  it("is one of a page's problems", () => {
    const tree = Page({ title: 'x', children: Table({ resource: 'items', parent: 'parnet_id' as never }) }) as LayoutNode
    expect(pageProblems({ name: 'p', title: 'P', tree }, { models: { items }, actions: () => new Set() })).toEqual(['<Page> › <Table resource="items">: parent: unknown field "parnet_id" on items'])
  })
})
