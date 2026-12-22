import { describe, expect, it } from 'vitest'
import { f } from '../fields'
import { resource } from '../resource'
import { restrictModel } from '../access/restrict'

const tasks = resource('tasks')
  .table('tasks')
  .fields({ id: f.integer().readOnly(), title: f.text(), owner_id: f.text(), secret: f.text().sensitive() })
  .primaryKey((r) => r.id)

const isMine = (records: readonly Record<string, unknown>[]) => records.map(() => true)

describe('.reader()', () => {
  it('keeps a reader field apart from the columns, read-only and optional, with the fields it reads, and its code beside the model', () => {
    const mine = tasks.reader('is_mine', { field: f.boolean(), reads: (r) => [r.owner_id], compute: isMine })
    const model = mine.toModel()
    expect(Object.keys(model.fields)).toEqual(['id', 'title', 'owner_id', 'secret'])
    expect(model.readers?.is_mine).toMatchObject({ name: 'is_mine', type: 'boolean', readOnly: true, nullable: true, filterable: false, sortable: false, reader: { reads: ['owner_id'] } })
    expect(mine.readerDefinitions()).toEqual({ is_mine: { reads: ['owner_id'], compute: isMine } })
  })

  it('refuses a reader field that takes a field name, reads nothing or a sensitive field, is a file or relation, or filters', () => {
    const reader = (name: string, field: Parameters<typeof tasks.reader>[1]['field'], reads: (r: { owner_id: { name: string }; secret: { name: string } }) => { name: string }[]) =>
      () => tasks.reader(name, { field, reads: reads as never, compute: isMine }).toModel()
    expect(reader('title', f.text(), (r) => [r.owner_id])).toThrow('reader field "title" has the name of a field of the resource')
    expect(reader('nothing', f.text(), () => [])).toThrow('reader field "nothing" reads no field')
    expect(reader('leak', f.text(), (r) => [r.secret])).toThrow('reader field "leak" reads "secret", which is sensitive, so no read carries it')
    expect(reader('owner', f.relation('users'), (r) => [r.owner_id])).toThrow('reader field "owner" is a relation field, which a reader field cannot be (not implemented)')
    expect(reader('sorted', f.text().sortable(), (r) => [r.owner_id])).toThrow('reader field "sorted" is filterable or sortable')
    expect(reader('masked', f.text().sensitive(), (r) => [r.owner_id])).toThrow('reader field "masked" is sensitive, which a reader field cannot be')
  })

  it("carries a reader field's own read rule with the fields' rules, so the caller's access asks it", () => {
    const leadOnly = () => false
    const ruled = tasks.reader('margin', { field: f.text().access({ read: leadOnly }), reads: (r) => [r.owner_id], compute: (records) => records.map(() => 'margin') })
    expect(ruled.fieldAccess().margin).toEqual({ read: leadOnly })
  })

  it('is readable by a caller who reads it and every field it reads', () => {
    const model = tasks.reader('is_mine', { field: f.boolean(), reads: (r) => [r.owner_id], compute: isMine }).toModel()
    const all = { create: [], update: [] }
    expect(restrictModel(model, { readableFields: ['id', 'owner_id', 'is_mine'], writableFields: all }).readers).toHaveProperty('is_mine')
    expect(restrictModel(model, { readableFields: ['id', 'is_mine'], writableFields: all }).readers).toBeUndefined()
    expect(restrictModel(model, { readableFields: ['id', 'owner_id'], writableFields: all }).readers).toBeUndefined()
  })
})
