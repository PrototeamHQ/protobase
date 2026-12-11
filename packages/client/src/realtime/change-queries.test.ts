import { describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { changeQueries } from './change-queries'

const todos = resource('todos').table('todos').fields({ id: f.integer().readOnly(), done: f.boolean().filterable() }).primaryKey((r) => r.id).live().toModel()
const lists = resource('lists').table('lists').fields({ id: f.integer().readOnly() }).primaryKey((r) => r.id).live().toModel()
const notes = resource('private_notes').table('private.notes').fields({ id: f.integer().readOnly() }).primaryKey((r) => r.id).live().toModel()
const tags = resource('tags').table('tags').fields({ id: f.integer().readOnly() }).primaryKey((r) => r.id).toModel()
const resources = [todos, lists, notes, tags]

describe('changeQueries', () => {
  it("follows each live resource a listener's schema and table name, with its filter", () => {
    expect(changeQueries(resources, [{ event: 'INSERT', table: 'todos', filter: 'done=eq.false' }, { event: '*', schema: 'private', table: 'notes' }])).toEqual([
      { listener: 0, resource: todos, filter: 'done = false' },
      { listener: 1, resource: notes },
    ])
  })

  it('follows every live table of the schema when the table is left out, and of any schema with *', () => {
    expect(changeQueries(resources, [{ event: '*', schema: 'public' }])).toEqual([{ listener: 0, resource: todos }, { listener: 0, resource: lists }])
    expect(changeQueries(resources, [{ event: '*', schema: '*', table: '*' }])).toHaveLength(3)
  })

  it("refuses a table that is no live resource of the caller's, and a filter it cannot follow", () => {
    expect(changeQueries(resources, [{ event: '*', table: 'tags' }])).toEqual({ error: 'Unable to subscribe to changes with given parameters. Please check Realtime is enabled for the given connect parameters: [schema: public, table: tags, filters: []]' })
    expect(changeQueries(resources, [{ event: '*', table: 'todos', filter: 'done=like.x' }])).toEqual({ error: expect.stringContaining('operator like is not supported') })
  })
})
