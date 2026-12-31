import { describe, expect, it } from 'vitest'
import { f } from './fields'
import type { NavRecentModel, StatusTone } from './model'
import { navRecentErrors } from './nav-recent'
import { resource } from './resource'
import { view } from './view'

const service = resource('services')
  .table('services')
  .fields({
    id: f.integer(),
    name: f.text().filterable().sortable(),
    status: f.enum(['running', 'deploying', 'stopped']).filterable(),
    updatedAt: f.timestamp().filterable().sortable(),
    notes: f.text(),
  })
  .primaryKey((r) => r.id)

const model = service.toModel()
const recent = (extra: Partial<NavRecentModel> = {}): NavRecentModel => ({ status: 'status', tones: { running: 'success', deploying: 'warning' }, ...extra })

describe('navRecentErrors', () => {
  it('accepts a status field, tones, a filter, an order and a limit', () => {
    expect(navRecentErrors(recent({ pulse: ['deploying'], filter: 'status != "stopped" OR updatedAt > now() - 7d', orderBy: 'updatedAt desc', limit: 5 }), model)).toEqual([])
  })

  it('accepts related() ANDed at the top of the filter, and refuses it anywhere else', () => {
    const mine = 'related(id, service_owners.service_id, (user_id = @user.id))'
    expect(navRecentErrors(recent({ filter: `${mine} AND status = "running"` }), model)).toEqual([])
    expect(navRecentErrors(recent({ filter: `${mine} OR status = "running"` }), model)).toEqual(["filter: related() only works in a list's filter, ANDed with the rest"])
    expect(navRecentErrors(recent({ filter: `${mine} AND state = "running"` }), model)).toHaveLength(1)
  })

  it('names an unknown status field', () => {
    expect(navRecentErrors(recent({ status: 'state' }), model)).toEqual(['status field "state" does not exist'])
  })

  it('accepts a group without a status, which lists titles alone', () => {
    expect(navRecentErrors({ orderBy: 'name asc', limit: 20 }, model)).toEqual([])
  })

  it('refuses pulse without a status', () => {
    expect(navRecentErrors({ pulse: ['deploying'] }, model)).toEqual(['pulse needs a status field'])
  })

  it('rejects tones outside the palette', () => {
    expect(navRecentErrors(recent({ tones: { running: 'green' as StatusTone } }), model)).toEqual(['tone "green" for "running" is not one of neutral, info, success, warning, danger'])
  })

  it('takes marks by fields of the record of the type each part reads, and refuses an unknown or mistyped one', () => {
    const marked = service.reader('unread', { field: f.boolean(), reads: (r) => [r.id], compute: () => [] }).reader('mentions', { field: f.integer(), reads: (r) => [r.id], compute: () => [] })
    const readable = { ...model, fields: { ...model.fields, ...marked.toModel().readers } }
    expect(navRecentErrors(recent({ marks: { strong: 'unread', count: 'mentions', label: 'notes' } }), readable)).toEqual([])
    expect(navRecentErrors(recent({ marks: {} }), readable)).toEqual(['marks names no field'])
    expect(navRecentErrors(recent({ marks: { strong: 'starred' } }), readable)).toEqual(['marks strong field "starred" does not exist'])
    expect(navRecentErrors(recent({ marks: { count: 'notes' } }), readable)).toEqual(['marks count field "notes" is a text field, not integer or bigint or decimal'])
  })

  it('rejects limits outside 1 to 20', () => {
    for (const limit of [0, 21, 2.5]) expect(navRecentErrors(recent({ limit }), model)).toEqual(['limit must be a whole number from 1 to 20'])
  })

  it('checks the filter and the order like the list API does', () => {
    expect(navRecentErrors(recent({ filter: 'notes = "x"' }), model)).toEqual([expect.stringMatching(/^filter: .*notes/)])
    expect(navRecentErrors(recent({ filter: 'status = ' }), model)).toEqual([expect.stringMatching(/^filter: /)])
    expect(navRecentErrors(recent({ orderBy: 'status desc' }), model)).toEqual([expect.stringMatching(/^orderBy: .*status/)])
  })

  it('takes the reader in its filter, which the server fills as it reads the list', () => {
    expect(navRecentErrors(recent({ filter: 'name = @user.id' }), model)).toEqual([])
  })
})

describe('view nav.recent', () => {
  it('keeps the group in the view model', () => {
    const built = view<typeof service>('services').nav({ group: 'Runtime', recent: { status: 'status', tones: { running: 'success' }, limit: 3 } }).toModel(model)
    expect(built.nav).toEqual({ group: 'Runtime', recent: { status: 'status', tones: { running: 'success' }, limit: 3 } })
    // @ts-expect-error unknown status field
    view<typeof service>('services').nav({ recent: { status: 'nope', tones: {} } })
  })

  it('keeps a group without a status, and types pulse only beside one', () => {
    const built = view<typeof service>('services').nav({ recent: { orderBy: 'name asc', limit: 20 } }).toModel(model)
    expect(built.nav).toEqual({ recent: { orderBy: 'name asc', limit: 20 } })
    // @ts-expect-error pulse needs a status
    view<typeof service>('services').nav({ recent: { pulse: ['deploying'] } })
  })

  it('throws from toModel when the group does not fit the resource', () => {
    expect(() => view<typeof service>('services').nav({ recent: { status: 'status', tones: {}, orderBy: 'notes asc' } }).toModel(model)).toThrow(/View "services": nav.recent orderBy: /)
    expect(() => view<typeof service>('services').nav({ recent: { marks: 'unread' as never } }).toModel(model)).toThrow(/View "services": nav.recent marks names the fields a mark reads/)
  })

  it('takes typing and unread as true, from a conversation page that has typing and read positions', () => {
    expect(navRecentErrors(recent({ typing: 'yes' as unknown as true }), model)).toEqual(['typing is true or left out'])
    const conversation = { resource: 'services', field: 'id', sender: 'name', time: 'updatedAt', text: 'notes' }
    const withPage = view<typeof service>('services').record({ conversation: { ...conversation, typing: true, readPosition: { resource: 'reads', field: 'service_id', message: 'last_id' } } })
    expect(withPage.nav({ recent: { typing: true, unread: true } }).toModel(model).nav).toEqual({ recent: { typing: true, unread: true } })
    const plain = view<typeof service>('services').record({ conversation })
    expect(() => plain.nav({ recent: { unread: true } }).toModel(model)).toThrow(/nav.recent.unread counts from the conversation's read positions/)
    expect(() => plain.nav({ recent: { typing: true } }).toModel(model)).toThrow(/nav.recent.typing shows the typing of the record's conversation/)
  })

  it('keeps a row tree as plain data of its own, and refuses one that is no layout element', () => {
    const row = { type: 'Field', props: { source: 'name', label: false }, children: [] }
    const built = view<typeof service>('services').nav({ recent: { row } }).toModel(model)
    expect(built.nav).toEqual({ recent: { row } })
    expect(built.nav?.recent?.row).not.toBe(row)
    expect(() => view<typeof service>('services').nav({ recent: { row: 'name' as never } })).toThrow('nav.recent.row takes one layout element, such as <Field source="status" label={false} />')
  })
})
