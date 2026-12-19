import { describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { withLookups } from '@protobase/schema/internal'
import { storedColumns, withoutReaders } from './reader-columns'

const model = withLookups(
  resource('tasks')
    .table('tasks')
    .fields({ id: f.integer(), title: f.text(), owner_id: f.text() })
    .primaryKey((r) => r.id)
    .reader('is_mine', { field: f.boolean(), reads: (r) => [r.owner_id], compute: () => [] })
    .toModel(),
)

describe('the columns of a read with reader fields', () => {
  it('reads the fields a reader field reads in its place, and every column when the read names none', () => {
    expect(storedColumns(model, ['id', 'is_mine'])).toEqual(['id', 'owner_id'])
    expect(storedColumns(model, ['owner_id', 'is_mine', 'title'])).toEqual(['owner_id', 'title'])
    expect(storedColumns(model, undefined)).toBeUndefined()
    expect(Object.keys(withoutReaders(model).fields)).toEqual(['id', 'title', 'owner_id'])
  })
})
