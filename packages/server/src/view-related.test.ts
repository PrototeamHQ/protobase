import { describe, expect, it } from 'vitest'
import { f, resource, view, type RelatedModel, type ResourceModel } from '@protobase/schema'
import { openErrors, relatedActionErrors, relatedErrors, relatedSectionErrors } from './view-related'

const tasks = resource('tasks').table('tasks').fields({ id: f.integer(), title: f.text() }).primaryKey((r) => r.id)
const versions = resource('versions').table('versions').fields({ taskId: f.relation('tasks'), number: f.integer() }).primaryKey((r) => [r.taskId, r.number])
const dependencies = resource('task_dependencies')
  .table('task_dependencies')
  .fields({ id: f.integer(), taskId: f.relation('tasks').filterable(), dependsOnId: f.relation('tasks'), versionId: f.relation('versions'), reason: f.text() })
  .primaryKey((r) => r.id)

const models: Record<string, ResourceModel> = { tasks: tasks.toModel(), versions: versions.toModel(), task_dependencies: dependencies.toModel() }

const section = (open: string): RelatedModel => ({ kind: 'related', title: 'Depends on', resource: 'task_dependencies', field: 'taskId', open })

describe('openErrors', () => {
  it('accepts a relation to a resource with a single-column key, and nothing without an open', () => {
    expect(openErrors(section('dependsOnId'), models)).toEqual([])
    expect(openErrors({ kind: 'related', title: 'Depends on', resource: 'task_dependencies', field: 'taskId' }, models)).toEqual([])
  })

  it('names what is wrong with the relation a row opens', () => {
    expect(openErrors(section('nope'), models)).toEqual(['open: unknown field "nope" on task_dependencies'])
    expect(openErrors(section('reason'), models)).toEqual(['open: "reason" on task_dependencies is not a relation'])
    expect(openErrors(section('taskId'), models)).toEqual(['open: "taskId" is the field that matches this record'])
    expect(openErrors(section('versionId'), models)).toEqual(['open: versions has a composite key, so its records cannot be opened from "versionId"'])
    const { versions: _, ...withoutVersions } = models
    expect(openErrors(section('versionId'), withoutVersions)).toEqual(['open: unknown resource "versions"'])
  })

  it('is part of what is wrong with the section', () => {
    expect(relatedErrors(section('dependsOnId'), 'tasks', models)).toEqual([])
    expect(relatedErrors(section('reason'), 'tasks', models)).toEqual(['open: "reason" on task_dependencies is not a relation'])
  })
})

describe('from', () => {
  const owner = resource('questions')
    .table('questions')
    .fields({ id: f.integer(), task_id: f.relation('tasks'), other_id: f.relation('versions'), secret: f.text().sensitive(), year: f.integer(), label: f.text() })
    .primaryKey((r) => r.id)
  const links = resource('task_links')
    .table('task_links')
    .fields({ id: f.integer(), task_id: f.relation('tasks').filterable(), kind: f.text().filterable() })
    .primaryKey((r) => r.id)
  const all: Record<string, ResourceModel> = { ...models, questions: owner.toModel(), task_links: links.toModel() }
  const pr = (o: Partial<RelatedModel>): RelatedModel => ({ kind: 'related', title: 'Pull requests', resource: 'task_links', field: 'task_id', from: 'task_id', filter: 'kind = "pr"', ...o })

  it("accepts a section listing the records sharing the record's task", () => {
    expect(relatedErrors(pr({}), 'questions', all)).toEqual([])
  })

  it('refuses the same section without from', () => {
    expect(relatedErrors(pr({ from: undefined }), 'questions', all)).toEqual(['"task_id" on task_links is not a relation to questions'])
  })

  it('names what is wrong with from', () => {
    expect(relatedErrors(pr({ from: 'nope' }), 'questions', all)).toEqual(['from: unknown field "nope" on questions'])
    expect(relatedErrors(pr({ from: 'secret' }), 'questions', all)).toEqual(['from: "secret" on questions is sensitive'])
    expect(relatedErrors(pr({ from: 'year' }), 'questions', all)).toEqual(['from: "year" on questions and "task_id" on task_links do not hold the same kind of value'])
    expect(relatedErrors(pr({ from: 'other_id' }), 'questions', all)).toEqual(['from: "other_id" on questions and "task_id" on task_links do not hold the same kind of value'])
    expect(relatedErrors(pr({ through: { resource: 'task_dependencies', field: 'taskId' } }), 'questions', all)).toEqual(['from and through cannot be combined'])
  })
})

describe('cards', () => {
  const cards = (o: Partial<RelatedModel>): RelatedModel => ({ kind: 'related', title: 'Depends on', resource: 'task_dependencies', field: 'taskId', ...o })
  const views = [view<typeof dependencies>('task_dependencies').actions((a) => [a.update('resolve', { label: 'Resolve', set: { reason: 'done' } })]).toModel()]

  it('accepts actions on cards when the view names them', () => {
    expect(relatedErrors(cards({ presentation: 'cards', actions: ['resolve'] }), 'tasks', models)).toEqual([])
    expect(relatedActionErrors(cards({ presentation: 'cards', actions: ['resolve'] }), views)).toEqual([])
  })

  it('refuses actions without cards, an unknown presentation and an action the view does not name', () => {
    expect(relatedErrors(cards({ actions: ['resolve'] }), 'tasks', models)).toEqual(['actions need presentation "cards" or "compact"'])
    expect(relatedErrors(cards({ presentation: 'grid' as never }), 'tasks', models)).toEqual(['presentation must be "cards", "compact" or "record", not "grid"'])
    expect(relatedActionErrors(cards({ presentation: 'cards', actions: ['approve'] }), views)).toEqual(['actions: "approve" is no named action of the task_dependencies view'])
  })

  it('shows one record without the options that page or open a list', () => {
    expect(relatedErrors(cards({ presentation: 'record', columns: ['reason'] }), 'tasks', models)).toEqual([])
    expect(relatedErrors(cards({ presentation: 'record', limit: 1, display: 'cards', actions: ['resolve'] }), 'tasks', models)).toEqual([
      'actions need presentation "cards" or "compact"',
      'presentation "record" shows one record, so it takes no limit',
      'presentation "record" shows one record, so it takes no display',
    ])
  })
})

describe('lines', () => {
  const steps = resource('steps')
    .table('steps')
    .fields({ id: f.integer(), taskId: f.relation('tasks').filterable(), position: f.integer().sortable(), title: f.text() })
    .primaryKey((r) => r.id)
    .position((r) => r.position, { within: (r) => r.taskId })
  const withSteps = { ...models, steps: steps.toModel() }
  const lines = (o: Partial<RelatedModel> = {}): RelatedModel => ({ kind: 'related', title: 'Steps', resource: 'steps', field: 'taskId', lines: true, ...o })

  it('accepts the records ordered within the record', () => {
    expect(relatedErrors(lines({ help: 'In order.', when: 'editing' }), 'tasks', withSteps)).toEqual([])
  })

  it('refuses records not ordered within the record, and the options that pick or page them', () => {
    expect(relatedErrors(lines({ resource: 'task_dependencies' }), 'tasks', withSteps)).toEqual(['lines need task_dependencies ordered within "taskId", with .position(..., { within })'])
    expect(relatedErrors(lines({ filter: 'taskId = 1', limit: 5 }), 'tasks', withSteps)).toEqual(['lines cannot be combined with "filter"', 'lines cannot be combined with "limit"'])
  })
})

describe('a section through a join resource', () => {
  const objectives = resource('objectives').table('objectives').fields({ id: f.integer() }).primaryKey((r) => r.id)
  const links = resource('objective_tasks')
    .table('objective_tasks')
    .fields({ objective_id: f.relation('objectives').filterable(), task_id: f.relation('tasks').filterable(), note: f.text().filterable(), hidden_id: f.relation('tasks') })
    .primaryKey((r) => [r.objective_id, r.task_id])
  const tasksWithKey = resource('tasks').table('tasks').fields({ id: f.integer().filterable(), title: f.text().filterable() }).primaryKey((r) => r.id)
  const all: Record<string, ResourceModel> = { objectives: objectives.toModel(), objective_tasks: links.toModel(), tasks: tasksWithKey.toModel() }
  const tasksOf = (key: string, field = 'id'): RelatedModel => ({ kind: 'related', title: 'Tasks', resource: 'tasks', field, through: { resource: 'objective_tasks', field: 'objective_id', key } })

  it('takes a key that meets the listed field', () => {
    expect(relatedSectionErrors(tasksOf('task_id'), 'objectives', all)).toEqual([])
  })

  it('may point at any resource by its key as text, once a filter names this one', () => {
    const about = resource('task_about').table('task_about').fields({ id: f.integer(), task_id: f.relation('tasks').filterable(), resource: f.text().filterable(), category: f.text().filterable(), record_key: f.text().filterable() }).primaryKey((r) => r.id)
    const section = (filter?: string, named: object = { resourceField: 'resource' }): RelatedModel => ({ kind: 'related', title: 'Tasks', resource: 'tasks', field: 'id', through: { resource: 'task_about', field: 'record_key', ...named, key: 'task_id', ...(filter && { filter }) } })
    const models = { ...all, task_about: about.toModel() }
    expect(relatedSectionErrors(section('resource = "objectives"'), 'objectives', models)).toEqual([])
    const unnamed = ['through: "record_key" on task_about holds the key of any resource as text, so it needs the filter resource = "objectives"']
    expect(relatedSectionErrors(section('resource = "objectives"', {}), 'objectives', models)).toEqual(['through: "record_key" on task_about holds the key of any resource as text, so name the field that says of which one with resourceField'])
    expect(relatedSectionErrors(section(), 'objectives', models)).toEqual(unnamed)
    expect(relatedSectionErrors(section('task_id = 1 AND (resource = "objectives")'), 'objectives', models)).toEqual([])
    // None of these keeps another resource's records out
    for (const filter of ['resource = "tasks"', 'task_id = 1', 'resource != "objectives"', 'NOT resource = "objectives"', 'resource = "objectives" OR task_id = 1', 'category = "objectives"', 'task_id = 1 AND category = "objectives"']) expect(relatedSectionErrors(section(filter), 'objectives', models), filter).toEqual(unnamed)
  })

  it('refuses a key that does not, or one no filter may read, which related() cannot go through', () => {
    expect(relatedSectionErrors(tasksOf('note'), 'objectives', all)).toEqual(['through: "note" on objective_tasks and "id" on tasks do not point at one resource'])
    expect(relatedSectionErrors(tasksOf('task_id', 'title'), 'objectives', all)).toEqual(['through: "task_id" on objective_tasks and "title" on tasks do not point at one resource'])
    expect(relatedSectionErrors(tasksOf('hidden_id'), 'objectives', all)).toEqual(['through: "hidden_id" on objective_tasks is not filterable'])
  })
})

describe('relatedActionErrors', () => {
  it("takes an action that only one role's own view declares, after the view everyone else gets, and refuses one no view has", () => {
    const everyone = view('notes').toModel()
    const admins = view('notes').forRoles(['admin']).actions((a) => [a.link('discard', { label: 'Discard', href: 'https://example.com' })]).toModel()
    expect(relatedActionErrors({ resource: 'notes', actions: ['discard'] }, [everyone, admins])).toEqual([])
    expect(relatedActionErrors({ resource: 'notes', actions: ['confirm'] }, [everyone, admins])).toEqual(['actions: "confirm" is no named action of the notes view'])
  })
})
