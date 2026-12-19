import { describe, expect, it } from 'vitest'
import type { TreeRecord } from './blocking-tree'
import { treeDeleteOps } from './tree-delete-ops'

const record = (id: string, parts: Array<string | number>): TreeRecord => ({ id, resource: id.split('/')[0]!, key: id.split('/')[1]!, parts, parent: '' })

describe('treeDeleteOps', () => {
  it('deletes the rounds in order, the deepest first, and the record last, each in the version the user saw', () => {
    const records = [{ ...record('orders/1', [1]), etag: '"o1"' }, record('lines/1,2', ['1', 2]), record('notes/9', [9])]
    expect(treeDeleteOps([['lines/1,2', 'notes/9'], ['orders/1']], records, { resource: 'companies', key: '7', etag: '"c7"' })).toEqual([
      { op: 'delete', resource: 'lines', key: ['1', 2] },
      { op: 'delete', resource: 'notes', key: 9 },
      { op: 'delete', resource: 'orders', key: 1, etag: '"o1"' },
      { op: 'delete', resource: 'companies', key: '7', etag: '"c7"' },
    ])
  })

  it('deletes only the record when nothing points at it', () => {
    expect(treeDeleteOps([], [], { resource: 'companies', key: '7', etag: '*' })).toEqual([{ op: 'delete', resource: 'companies', key: '7', etag: '*' }])
  })
})
