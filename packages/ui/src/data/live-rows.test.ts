import { describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { apiValue, applyRows, rowOf } from './live-rows'

const messages = resource('messages').table('messages')
  .fields({ id: f.integer(), body: f.text(), mentions: f.json(), sent_at: f.timestamp(), pinned: f.boolean(), channel_id: f.relation('channels') })
  .primaryKey((r) => r.id).toModel()
const fields = ['id', 'body', 'sent_at']
const page = (...items: Record<string, unknown>[]) => ({ items, nextPageToken: '', totalSizeEstimate: items.length })
const data = (...pages: ReturnType<typeof page>[]) => ({ pages, pageParams: pages.map(() => '') })

describe('apiValue', () => {
  it('reads a column as the API answers its field', () => {
    expect(apiValue(messages.fields.id!, '42')).toEqual({ value: 42 })
    expect(apiValue(messages.fields.pinned!, 't')).toEqual({ value: true })
    expect(apiValue(messages.fields.mentions!, '["u1"]')).toEqual({ value: ['u1'] })
    expect(apiValue(messages.fields.sent_at!, '2026-12-11 14:48:30.26+00')).toEqual({ value: '2026-12-11T14:48:30.260Z' })
    expect(apiValue(messages.fields.channel_id!, '7')).toEqual({ value: 7 })
    expect(apiValue(messages.fields.body!, null)).toEqual({ value: null })
  })
})

describe('rowOf', () => {
  it('is undefined when a field is not among the values', () => {
    expect(rowOf(messages, fields, { id: '1', body: 'hi' })).toBeUndefined()
    expect(rowOf(messages, fields, { id: '1', body: 'hi', sent_at: '2026-12-11 14:48:30+00' })).toEqual({ id: 1, body: 'hi', sent_at: '2026-12-11T14:48:30.000Z' })
  })
})

describe('applyRows', () => {
  const at = '2026-12-11 14:48:30+00'
  const held = data(page({ id: 2, body: 'two', etag: 'e2' }, { id: 1, body: 'one' }), page({ id: 0, body: 'zero' }))

  it('puts a row that enters on top of a list newest first, its key among its values', () => {
    const applied = applyRows(held, messages, fields, true, [{ key: {}, values: { id: '3', body: 'three', sent_at: at }, effect: 'enter' }])
    expect(applied!.pages[0]!.items.map((item) => item.id)).toEqual([3, 2, 1])
  })

  it('changes a row it holds in place, keeping what the stream does not carry', () => {
    const applied = applyRows(held, messages, fields, true, [{ key: { id: '2' }, values: { id: '2', body: 'TWO', sent_at: at }, effect: 'update' }])
    expect(applied!.pages[0]!.items[0]).toEqual({ id: 2, body: 'TWO', sent_at: '2026-12-11T14:48:30.000Z', etag: 'e2' })
  })

  it('takes out a row that leaves, and passes over a change of one beyond the pages read', () => {
    const applied = applyRows(held, messages, fields, true, [
      { key: { id: '0' }, effect: 'leave' },
      { key: { id: '9' }, values: { id: '9', body: 'old', sent_at: at }, effect: 'update' },
    ])
    expect(applied!.pages.map((p) => p.items.map((item) => item.id))).toEqual([[2, 1], []])
  })

  it('reads the list again for a new row in another order or one without every field', () => {
    expect(applyRows(held, messages, fields, false, [{ key: { id: '3' }, values: { id: '3', body: 'x', sent_at: at }, effect: 'enter' }])).toBeUndefined()
    expect(applyRows(held, messages, fields, true, [{ key: { id: '3' }, values: { id: '3' }, effect: 'enter' }])).toBeUndefined()
  })
})
