import { describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { changeFilter } from './change-filter'

const todos = resource('todos')
  .table('todos')
  .fields({ id: f.integer().readOnly(), title: f.text().filterable(), done: f.boolean().filterable(), list_id: f.relation('lists').filterable(), dueAt: f.timestamp().column('due_at').filterable() })
  .primaryKey((r) => r.id)
  .toModel()

describe('changeFilter', () => {
  it.each([
    ['id=eq.5', 'id = "5"'],
    ['id=neq.5', 'id != "5"'],
    ['id=lt.5', 'id < "5"'],
    ['id=lte.5', 'id <= "5"'],
    ['id=gt.5', 'id > "5"'],
    ['id=gte.5', 'id >= "5"'],
    ['title=eq.a "quoted" title', 'title = "a \\"quoted\\" title"'],
    ['done=eq.false', 'done = false'],
    ['done=is.true', 'done = true'],
    ['list_id=is.null', 'isNull(list_id)'],
    ['list_id=in.(1,2, "3")', 'in(list_id, "1", "2", "3")'],
  ])('writes %s as the list filter %s', (filter, text) => {
    expect(changeFilter(todos, filter)).toBe(text)
  })

  it("names a field by its column, as the table's rows do", () => {
    expect(changeFilter(todos, 'due_at=gt.2026-01-01')).toBe('dueAt > "2026-01-01"')
  })

  it('refuses a text pattern, which a live query cannot follow, and a column the resource has no field for', () => {
    expect(changeFilter(todos, 'title=like.%milk%')).toEqual({ error: expect.stringContaining('operator like is not supported') })
    expect(changeFilter(todos, 'title=ilike.%milk%')).toEqual({ error: expect.stringContaining('operator ilike is not supported') })
    expect(changeFilter(todos, 'owner=eq.u1')).toEqual({ error: 'invalid column for filter owner' })
    expect(changeFilter(todos, 'title')).toEqual({ error: 'invalid filter title: write it as column=operator.value' })
    expect(changeFilter(todos, 'list_id=in.1,2')).toEqual({ error: 'invalid filter list_id=in.1,2: write in.(a,b)' })
  })
})
