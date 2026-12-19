import { describe, expect, it } from 'vitest'
import { f, resource, view } from '@protobase/schema'
import { checkViews } from './check-views'
import type { Registry } from './registry'

const tasks = resource('tasks').table('tasks').fields({ id: f.integer() }).primaryKey((r) => r.id)
const gos = resource('gos').table('gos').fields({ id: f.integer(), task_id: f.relation('tasks').filterable() }).primaryKey((r) => r.id)
const files = resource('files')
  .table('files')
  .fields({ id: f.integer(), go_id: f.relation('gos').filterable(), task_id: f.relation('tasks').filterable(), owner_id: f.relation('tasks'), file: f.file(), name: f.text() })
  .primaryKey((r) => r.id)

const registry = { entries: [tasks, gos, files].map((built) => ({ name: built.toModel().name, model: built.toModel() })) } as unknown as Registry

const withSiblings = (hints: Parameters<ReturnType<typeof view<typeof files>>['fields']>[0]) => view<typeof files>('files').fields(hints).toModel()

describe('file siblings', () => {
  it("takes the relations a list filters by, nearest first", () => {
    expect(() => checkViews(registry, [withSiblings((r) => ({ file: r.file.siblings(['go_id', 'task_id']) }))])).not.toThrow()
  })

  it('refuses siblings of a field that holds no file, and fields that are no relation it can read by', () => {
    expect(() => checkViews(registry, [withSiblings((r) => ({ name: r.name.siblings(['task_id']) }))])).toThrow('siblings of "name" need a file field, not text')
    expect(() => checkViews(registry, [withSiblings((r) => ({ file: r.file.siblings(['project_id']) }))])).toThrow('siblings of "file" name field "project_id", which files does not have')
    expect(() => checkViews(registry, [withSiblings((r) => ({ file: r.file.siblings(['name']) }))])).toThrow('siblings of "file" name "name", which is text, not a relation')
    expect(() => checkViews(registry, [withSiblings((r) => ({ file: r.file.siblings(['owner_id']) }))])).toThrow('siblings of "file" name "owner_id", which is not filterable')
  })

  it('refuses no fields, or one twice, as it is declared', () => {
    expect(() => withSiblings((r) => ({ file: r.file.siblings([]) }))).toThrow("r.file.siblings names the relation fields whose records hold its siblings, each once, such as ['task_id']")
    expect(() => withSiblings((r) => ({ file: r.file.siblings(['task_id', 'task_id']) }))).toThrow('each once')
  })
})
