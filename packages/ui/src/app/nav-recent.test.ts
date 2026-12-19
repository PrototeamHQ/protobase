import { describe, expect, it } from 'vitest'
import { Field, Row, Text } from '@protobase/layout'
import type { NavRecentModel, ResourceModel, ViewModel } from '@protobase/schema'
import { recentMarks, recentRecords, recentRequest, recentRowDiffers } from './nav-recent'
import { recordTitleOf } from './titles/record-title-of'

const model = { name: 'services', table: { name: 'services' }, primaryKey: ['id'], fields: { id: { name: 'id', type: 'text' }, name: { name: 'name', type: 'text' }, state: { name: 'state', type: 'enum' } } } as unknown as ResourceModel
const view = { resource: 'services', title: 'name', list: { columns: ['name'], sort: [['name', 'asc']] }, fields: {}, filters: [], layout: [], actions: [] } as unknown as ViewModel
const stored = recordTitleOf({}, { user: undefined, member: () => undefined })
const recent: NavRecentModel = { status: 'state', tones: { running: 'success', failed: 'danger', deploying: 'warning' }, pulse: ['deploying'] }

describe('recentRequest', () => {
  it('defaults to the list sort, three records and only the fields it shows', () => {
    expect(recentRequest(model, view, recent)).toEqual({ filter: '', orderBy: 'name asc', pageSize: 3, fields: ['id', 'name', 'state'] })
  })

  it('asks for no status field in a group without one', () => {
    expect(recentRequest(model, view, { limit: 20 })).toMatchObject({ pageSize: 20, fields: ['id', 'name'] })
  })

  it('asks for the fields a derived title reads', () => {
    const derived = { ...view, titleFrom: { rule: 'members', fields: ['state'] } } as ViewModel
    expect(recentRequest(model, derived, { limit: 5 }).fields).toEqual(['id', 'name', 'state'])
  })

  it("asks for the fields the group's row tree reads, so its rows need no read of their own", () => {
    const row = Row({ children: [Field({ source: 'state', label: false }), Text({ children: '{{@root.name}}' })] })
    expect(recentRequest(model, view, { limit: 5, row }).fields).toEqual(['id', 'name', 'state'])
  })

  it('uses the configured filter, order and limit', () => {
    expect(recentRequest(model, view, { ...recent, filter: 'state != "stopped"', orderBy: 'name desc', limit: 5 })).toMatchObject({ filter: 'state != "stopped"', orderBy: 'name desc', pageSize: 5 })
  })
})

describe('recentRecords', () => {
  const rows = [
    { id: 's1', name: 'api', state: 'running' },
    { id: 's2', name: 'worker', state: 'deploying' },
    { id: 's/3', name: null, state: 'paused' },
  ]

  it('titles, links and colours each record', () => {
    expect(recentRecords(model, view, recent, rows, '/admin', 's2', stored)).toEqual([
      { id: 's1', label: 'api', href: '/admin/services/s1', status: { label: 'running', tone: 'success', pulse: false }, active: false },
      { id: 's2', label: 'worker', href: '/admin/services/s2', status: { label: 'deploying', tone: 'warning', pulse: true }, active: true },
      { id: 's/3', label: 's/3', href: '/admin/services/s%2F3', status: { label: 'paused', tone: 'neutral', pulse: false }, active: false },
    ])
  })

  it("gives each record what the group's row shows for it, by its row and key", () => {
    const records = recentRecords(model, view, { limit: 3 }, rows, '/admin', undefined, stored, (row, key) => `${key}: ${String(row.state)}`)
    expect(records.map((record) => record.content)).toEqual(['s1: running', 's2: deploying', 's/3: paused'])
  })

  it("titles each record for the reader by the view's derived title", () => {
    const derived = { ...view, titleFrom: { rule: 'owner', fields: ['name'] } } as ViewModel
    const titleOf = recordTitleOf({ owner: (row, reader) => `${row.name} for ${reader.user?.name}` }, { user: { id: 'u-maya', name: 'Maya' } as never, member: () => undefined })
    expect(recentRecords(model, derived, { orderBy: 'name asc' }, rows, '/admin', undefined, titleOf).map((record) => record.label)).toEqual(['api for Maya', 'worker for Maya', 'null for Maya'])
  })

  it('leaves the status out in a group without a status field', () => {
    expect(recentRecords(model, view, { orderBy: 'name asc' }, rows, '/admin', 's1', stored)[0]).toEqual({ id: 's1', label: 'api', href: '/admin/services/s1', active: true })
  })

  it("shows the status by the view's value label", () => {
    const labelled = { ...view, fields: { state: { valueLabels: { deploying: 'Rolling out' } } } } as ViewModel
    expect(recentRecords(model, labelled, recent, rows, '/admin', undefined, stored)[1]).toMatchObject({ status: { label: 'Rolling out', tone: 'warning', pulse: true } })
  })
})

describe('recentRowDiffers', () => {
  const rows = [{ id: 's1', name: 'api', state: 'deploying' }]
  const fields = ['id', 'name', 'state']

  it('is true when the record now shows another status or title than its row', () => {
    expect(recentRowDiffers(model, fields, rows, 's1', { id: 's1', name: 'api', state: 'running', url: 'https://api.test' })).toBe(true)
    expect(recentRowDiffers(model, fields, rows, 's1', { id: 's1', name: 'gateway', state: 'deploying' })).toBe(true)
  })

  it('is false when the shown fields are unchanged or the record is not in the group', () => {
    expect(recentRowDiffers(model, fields, rows, 's1', { id: 's1', name: 'api', state: 'deploying', url: 'https://api.test' })).toBe(false)
    expect(recentRowDiffers(model, fields, rows, 's9', { id: 's9', name: 'other', state: 'running' })).toBe(false)
  })
})

describe('recentMarks', () => {
  const unread = (resource: string) => (resource === 'services' ? { s1: { strong: true, count: 2 } } : undefined)

  it("calls the project UI's hook the group names with the group's resource", () => {
    const useMarks = recentMarks('services', { marks: 'unread' }, { unread })
    expect(useMarks?.([])).toEqual({ s1: { strong: true, count: 2 } })
  })

  it('marks each record by the fields the group names, as the list read returned them', () => {
    const marked: NavRecentModel = { marks: { strong: 'is_unread', count: 'mentions', label: 'mark_label', person: 'other_id' } }
    const rows = [
      { id: 's1', name: 'api', is_unread: true, mentions: '3', mark_label: '3 mentions', other_id: 'u-sam' },
      { id: 's2', name: 'web', is_unread: false, mentions: 0, mark_label: null, other_id: null },
    ]
    expect(recentRequest(model, view, marked).fields).toEqual(['id', 'name', 'is_unread', 'mentions', 'mark_label', 'other_id'])
    const records = recentRecords(model, view, marked, rows, '/admin', undefined, stored)
    expect(recentMarks('services', marked, undefined)?.(records)).toEqual({ s1: { strong: true, count: 3, label: '3 mentions', person: 'u-sam' }, s2: { count: 0 } })
  })

  it('marks nothing for a group without marks, or one naming a hook no UI config registers', () => {
    expect(recentMarks('services', {}, { unread })).toBeUndefined()
    expect(recentMarks('services', { marks: 'starred' }, { unread })).toBeUndefined()
    expect(recentMarks('services', { marks: 'unread' }, undefined)).toBeUndefined()
    expect(recentMarks('services', { marks: 'toString' }, {})).toBeUndefined()
  })
})

