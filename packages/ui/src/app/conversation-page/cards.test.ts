import { describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { cardRows, cardsByMessage } from './cards'

const suggestions = resource('suggestions')
  .table('suggestions')
  .fields({ id: f.integer().readOnly(), message_id: f.relation('messages').filterable(), title: f.text() })
  .primaryKey((r) => r.id)
  .toModel()

const card = (id: number, message: number) => ({ id, message_id: message, title: `Card ${id}`, etag: `"${id}"`, permissions: { update: true } })

describe('cardsByMessage', () => {
  it('gives each message its cards in the order they came, as records an action runs on', () => {
    const byMessage = cardsByMessage([card(1, 10), card(2, 11), card(3, 10)], suggestions, { resource: 'suggestions', field: 'message_id' })
    expect(byMessage.get('10')?.map((scope) => scope.key)).toEqual(['1', '3'])
    expect(byMessage.get('11')).toEqual([{ model: suggestions, record: card(2, 11), key: '2', etag: '"2"', permissions: { update: true } }])
  })
})

describe('cardRows', () => {
  it('keeps the cards a page showed while it is read anew, and takes what the read brings', () => {
    const shown = [card(1, 10), card(2, 20)]
    expect(cardRows([{ messages: ['10', '11'], rows: undefined }, { messages: ['20'], rows: [] }], 'message_id', shown)).toEqual([card(1, 10)])
    expect(cardRows([{ messages: ['10', '11'], rows: [card(3, 11)] }], 'message_id', shown)).toEqual([card(3, 11)])
  })
})
