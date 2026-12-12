import { describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { apiValue, applyRows, rowOf, type LiveRowsList } from './live-rows'

const channels = resource('channels').table('channels').fields({ id: f.integer(), name: f.text() }).primaryKey((r) => r.id).toModel()
const codes = resource('codes').table('codes').fields({ code: f.text() }).primaryKey((r) => r.code).toModel()
const messages = resource('messages').table('messages')
  .fields({ id: f.integer(), body: f.text(), mentions: f.json(), sent_at: f.timestamp(), pinned: f.boolean(), channel_id: f.relation('channels'), code: f.relation('codes') })
  .primaryKey((r) => r.id).toModel()
const models = { channels, codes, messages }
const fields = ['id', 'body', 'sent_at']
const list: LiveRowsList = { models, model: messages, fields, newestBy: 'sent_at', labelled: [] }
const page = (...items: Record<string, unknown>[]) => ({ items, nextPageToken: '', totalSizeEstimate: items.length })
const data = (...pages: ReturnType<typeof page>[]) => ({ pages, pageParams: pages.map(() => '') })

describe('apiValue', () => {
  it('reads a column as the API answers its field', () => {
    expect(apiValue(models, messages.fields.id!, '42')).toEqual({ value: 42 })
    expect(apiValue(models, messages.fields.pinned!, 't')).toEqual({ value: true })
    expect(apiValue(models, messages.fields.mentions!, '["u1"]')).toEqual({ value: ['u1'] })
    expect(apiValue(models, messages.fields.sent_at!, '2026-12-11 14:48:30.26+00')).toEqual({ value: '2026-12-11T14:48:30.260Z' })
    expect(apiValue(models, messages.fields.body!, null)).toEqual({ value: null })
  })

  it('reads a relation as the key of the record it points at, and not one to a resource the page does not know', () => {
    expect(apiValue(models, messages.fields.channel_id!, '7')).toEqual({ value: 7 })
    expect(apiValue(models, messages.fields.code!, '0042')).toEqual({ value: '0042' })
    expect(apiValue({ messages }, messages.fields.channel_id!, '7')).toBeUndefined()
  })
})

describe('rowOf', () => {
  it('is undefined when a field is not among the values', () => {
    expect(rowOf(models, messages, fields, { id: '1', body: 'hi' })).toBeUndefined()
    expect(rowOf(models, messages, fields, { id: '1', body: 'hi', sent_at: '2026-12-11 14:48:30+00' })).toEqual({ id: 1, body: 'hi', sent_at: '2026-12-11T14:48:30.000Z' })
  })
})

describe('applyRows', () => {
  const at = '2026-12-11 14:48:30+00'
  const before = '2026-12-11T14:48:00.000Z'
  const held = data(page({ id: 2, body: 'two', sent_at: before, etag: 'e2' }, { id: 1, body: 'one', sent_at: before }), page({ id: 0, body: 'zero', sent_at: before }))

  it('puts a row that enters on top of a list newest first, its key among its values', () => {
    const applied = applyRows(held, list, [{ key: {}, values: { id: '3', body: 'three', sent_at: at }, effect: 'enter' }])
    expect(applied!.pages[0]!.items.map((item) => item.id)).toEqual([3, 2, 1])
  })

  it('changes a row it holds in place, keeping what the stream does not carry', () => {
    const applied = applyRows(held, list, [{ key: { id: '2' }, values: { id: '2', body: 'TWO', sent_at: '2026-12-11 14:48:00+00' }, effect: 'update' }])
    expect(applied!.pages[0]!.items[0]).toEqual({ id: 2, body: 'TWO', sent_at: before, etag: 'e2' })
  })

  it('takes out a row that leaves, and passes over a change of one beyond the pages read', () => {
    const applied = applyRows(held, list, [
      { key: { id: '0' }, effect: 'leave' },
      { key: { id: '9' }, values: { id: '9', body: 'old', sent_at: at }, effect: 'update' },
    ])
    expect(applied!.pages.map((p) => p.items.map((item) => item.id))).toEqual([[2, 1], []])
  })

  it('reads the list again for a new row in another order or one without every field', () => {
    expect(applyRows(held, { ...list, newestBy: undefined }, [{ key: { id: '3' }, values: { id: '3', body: 'x', sent_at: at }, effect: 'enter' }])).toBeUndefined()
    expect(applyRows(held, list, [{ key: { id: '3' }, values: { id: '3' }, effect: 'enter' }])).toBeUndefined()
  })

  it('tells composite text keys apart when their parts hold commas', () => {
    const pairs = resource('pairs').table('pairs').fields({ a: f.text(), b: f.text() }).primaryKey((r) => [r.a, r.b]).toModel()
    const pairList: LiveRowsList = { models: { pairs }, model: pairs, fields: ['a', 'b'], labelled: [] }
    const both = data(page({ a: 'a,b', b: 'c' }, { a: 'a', b: 'b,c' }))
    const applied = applyRows(both, pairList, [{ key: { a: 'a,b', b: 'c' }, effect: 'leave' }])
    expect(applied!.pages[0]!.items).toEqual([{ a: 'a', b: 'b,c' }])
  })

  it('reads the list again for a change that names no whole key, or a list that reads none', () => {
    expect(applyRows(held, list, [{ key: {}, effect: 'leave' }])).toBeUndefined()
    expect(applyRows(held, { ...list, fields: ['body', 'sent_at'] }, [{ key: { id: '2' }, effect: 'leave' }])).toBeUndefined()
  })

  it('reads the list again for a new row older than the newest held, or a held one whose order value changed', () => {
    expect(applyRows(held, list, [{ key: { id: '3' }, values: { id: '3', body: 'x', sent_at: '2026-12-11 14:47:00+00' }, effect: 'enter' }])).toBeUndefined()
    expect(applyRows(held, list, [{ key: { id: '1' }, values: { id: '1', body: 'one', sent_at: at }, effect: 'update' }])).toBeUndefined()
  })

  it('reads the list again for a relation whose name the pages do not hold', () => {
    const named = { ...list, fields: [...fields, 'channel_id'], labelled: ['channel_id'] }
    const labelled = { ...held, pages: [{ ...held.pages[0]!, labels: { channel_id: { '7': 'General' } } }, held.pages[1]!] }
    const row = (channel: string) => ({ key: { id: '3' }, values: { id: '3', body: 'x', sent_at: at, channel_id: channel }, effect: 'enter' as const })
    expect(applyRows(labelled, named, [row('7')])!.pages[0]!.items[0]).toMatchObject({ id: 3, channel_id: 7 })
    expect(applyRows(labelled, named, [row('8')])).toBeUndefined()
  })
})
