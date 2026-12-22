import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { createClient } from '@protobase/client'
import { f, l, resource } from '@protobase/schema'
import { keys } from '../../data/query-keys'
import { recordPageQueries } from './record-page-queries'

const tasks = resource('tasks').table('tasks').fields({ id: f.integer().readOnly(), title: f.text(), team_id: f.integer() }).primaryKey((r) => r.id).toModel()
const claims = resource('claims').table('claims').fields({ id: f.integer().readOnly(), task_id: f.relation('tasks'), who: f.text() }).primaryKey((r) => r.id).toModel()
const notes = resource('notes').table('notes').fields({ id: f.integer().readOnly(), team_id: f.integer(), body: f.text() }).primaryKey((r) => r.id).toModel()

const reader = { client: createClient({ fetch: async () => new Response('{}') } as never), queryClient: new QueryClient(), resources: { tasks, claims, notes }, views: {}, fieldTypes: undefined, xs: false }
const keysOf = (layout: Parameters<typeof recordPageQueries>[2], shown: Parameters<typeof recordPageQueries>[3]) => recordPageQueries(reader, tasks, layout, shown).map((query) => query.queryKey)

describe('recordPageQueries', () => {
  it("starts a related section's rows and count, the history and the comments with the record's key", () => {
    const started = keysOf([l.related('Claims', { resource: 'claims', field: 'task_id', count: true }), l.history('History', { limit: 5 }), l.comments()], { recordKey: '7' })
    expect(started).toHaveLength(4)
    expect(started[0]!.slice(0, 6)).toEqual(keys.list('claims', 'task_id = "7"', '', 10, 'embedded').slice(0, 6))
    expect(started[1]).toEqual(keys.count('claims', 'task_id = "7"'))
    expect(started[2]).toEqual(keys.history('tasks', '7', 5))
    expect(started[3]).toEqual(keys.comments('tasks', '7'))
  })

  it('starts what the shown tab draws, and only the counts of a closed group', () => {
    const layout = [
      l.tab('Work', [l.related('Claims', { resource: 'claims', field: 'task_id' })]),
      l.tab('Talk', [l.comments()]),
      l.group('More', [l.related('Claims', { resource: 'claims', field: 'task_id' })], { collapsed: true, count: true }),
    ]
    expect(keysOf(layout, { recordKey: '7', tab: 'Talk' })).toEqual([keys.comments('tasks', '7'), keys.count('claims', 'task_id = "7"')])
  })

  it('leaves a section that matches a field of the record to read once the record has loaded', () => {
    expect(keysOf([l.related('Notes', { resource: 'notes', field: 'team_id', from: 'team_id' })], { recordKey: '7' })).toEqual([])
  })

  it('leaves a section the read view does not show, or shows only while a condition holds, to read once it draws', () => {
    expect(keysOf([l.comments('Comments', { when: 'editing' }), l.related('Claims', { resource: 'claims', field: 'task_id', when: "title = 'x'" }), l.history('History', { limit: 5 })], { recordKey: '7' })).toEqual([keys.history('tasks', '7', 5)])
  })

  it("starts the first tab the read view draws by the tab's own when, and none while a tab waits on the record", () => {
    const formOnly = [l.tab('Work', [l.related('Claims', { resource: 'claims', field: 'task_id' })], { when: 'editing' }), l.tab('Talk', [l.comments()])]
    expect(keysOf(formOnly, { recordKey: '7' })).toEqual([keys.comments('tasks', '7')])
    const onRecord = [l.tab('Work', [l.related('Claims', { resource: 'claims', field: 'task_id' })], { when: "title = 'x'" }), l.tab('Talk', [l.comments()])]
    expect(keysOf(onRecord, { recordKey: '7' })).toEqual([])
  })
})

