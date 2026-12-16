import { describe, expect, it } from 'vitest'
import { Card, Field, Row } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { checkNavRows, withNavRow } from './view-nav-row'

const rooms = resource('rooms')
  .table('rooms')
  .fields({ id: f.integer().readOnly().filterable().sortable(), topic: f.text(), member_ids: f.json() })
  .primaryKey((r) => r.id)

const models = { rooms: rooms.toModel() }
const input = { models, actions: () => new Set<string>() }
const roomsView = (row: ReturnType<typeof Field>) => view<typeof rooms>('rooms').nav({ recent: { limit: 5, row } }).toModel(models.rooms)

describe('checkNavRows', () => {
  it('accepts a row that reads its record, and fails on one that does not fit a row or names a field it does not have', () => {
    expect(() => checkNavRows([roomsView(Row({ children: [Field({ source: 'member_ids', label: false }), Field({ source: 'topic' })] }))], input)).not.toThrow()
    expect(() => checkNavRows([roomsView(Field({ source: 'topik' }))], input)).toThrow('View "rooms" nav.recent.row: <Field source="topik">: "topik" is no field of rooms (@root); did you mean topic?')
    expect(() => checkNavRows([roomsView(Card({ title: 'x' }))], input)).toThrow('View "rooms" nav.recent.row: <Card>: <Card> does not fit a sidebar row')
  })
})

describe('withNavRow', () => {
  const access = (hidden: string[]) => ({
    models: { rooms: { ...models.rooms, fields: Object.fromEntries(Object.entries(models.rooms.fields).filter(([name]) => !hidden.includes(name))) } },
    permissions: {},
    actions: () => new Set<string>(),
  })
  const both = roomsView(Row({ children: [Field({ source: 'member_ids' }), Field({ source: 'topic' })] }))

  it('keeps what the caller may read of the row', () => {
    expect(withNavRow(both, access(['topic'])).nav?.recent?.row).toEqual(Row({ children: [Field({ source: 'member_ids' })] }))
  })

  it('leaves out a row the caller can read nothing of, keeping the rest of the group', () => {
    expect(withNavRow(roomsView(Field({ source: 'topic' })), access(['topic'])).nav).toEqual({ recent: { limit: 5 } })
  })
})
