import { describe, expect, it } from 'vitest'
import { f, resource, type ResourceModel } from '@protobase/schema'
import { cardsErrors, pruneCards } from './view-conversation-cards'

const messages = resource('messages').table('messages').fields({ id: f.integer().readOnly().filterable(), body: f.text() }).primaryKey((r) => r.id).toModel()

const suggestions = resource('suggestions')
  .table('suggestions')
  .fields({ id: f.integer().readOnly(), message_id: f.relation('messages').filterable(), detail: f.text(), state: f.enum(['open', 'confirmed']), secret: f.text().sensitive(), link: f.relation('messages').sensitive() })
  .primaryKey((r) => r.id)
  .toModel()

const models = { messages, suggestions }
const cards = { resource: 'suggestions', field: 'message_id', fields: ['detail', 'state', 'message_id.body'], tone: 'state', actions: ['confirm'] }

const without = (model: ResourceModel, ...names: string[]): ResourceModel => ({ ...model, fields: Object.fromEntries(Object.entries(model.fields).filter(([name]) => !names.includes(name))) })

describe('cardsErrors', () => {
  it('takes a resource pointing at the messages, its fields and a tone', () => {
    expect(cardsErrors(cards, 'messages', models)).toEqual([])
    expect(cardsErrors({ resource: 'suggestions', field: 'message_id' }, 'messages', models)).toEqual([])
  })

  it('names a missing resource and fields that do not fit', () => {
    expect(cardsErrors({ ...cards, resource: 'nope' }, 'messages', models)).toEqual(['unknown resource "nope"'])
    expect(cardsErrors({ ...cards, field: 'detail', fields: ['secret'], tone: 'detail' }, 'messages', models)).toEqual([
      'field: "detail" on suggestions is not filterable',
      'fields: "secret" is sensitive, so a card cannot show it',
      'tone: "detail" on suggestions is not an enum',
    ])
    expect(cardsErrors({ ...cards, fields: ['link.body'] }, 'messages', models)).toEqual(['fields: "link.body" is sensitive, so a card cannot show it'])
    expect(cardsErrors({ ...cards, fields: ['gone'] }, 'messages', models)).toEqual([expect.stringMatching(/^fields: .*gone/)])
  })
})

describe('pruneCards', () => {
  it('keeps what the caller reads, and goes without the resource or its relation', () => {
    expect(pruneCards(cards, models)).toEqual(cards)
    expect(pruneCards(cards, { messages: without(messages, 'body'), suggestions: without(suggestions, 'state') })).toEqual({ resource: 'suggestions', field: 'message_id', fields: ['detail'], actions: ['confirm'] })
    expect(pruneCards(cards, { messages })).toBeUndefined()
    expect(pruneCards(cards, { messages, suggestions: without(suggestions, 'message_id') })).toBeUndefined()
  })
})
