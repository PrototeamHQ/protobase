import { describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { changePayload } from './change-payload'

const todos = resource('todos').table('app.todos').fields({ id: f.integer().readOnly(), title: f.text() }).primaryKey((r) => r.id).toModel()
const at = new Date('2026-12-01T10:00:00.000Z')
const common = { schema: 'app', table: 'todos', commit_timestamp: '2026-12-01T10:00:00.000Z', errors: null }

describe('changePayload', () => {
  it('hands an insert on with its whole row', () => {
    expect(changePayload(todos, { operation: 'insert', key: { id: '2' }, new: { title: 'milk' }, subscriptions: [{ id: 0, effect: 'enter' }] }, at)).toEqual({ ...common, eventType: 'INSERT', new: { id: 2, title: 'milk' }, old: {} })
  })

  it('hands an update on that the filter holds for now, with the row before only when the table gives it', () => {
    expect(changePayload(todos, { operation: 'update', key: { id: '2' }, new: { title: 'eggs' }, subscriptions: [{ id: 0, effect: 'update' }] }, at)).toEqual({ ...common, eventType: 'UPDATE', new: { id: 2, title: 'eggs' }, old: {} })
    expect(changePayload(todos, { operation: 'update', key: { id: '2' }, new: { title: 'eggs' }, old: { title: 'milk' }, subscriptions: [{ id: 0, effect: 'enter' }] }, at)).toEqual({ ...common, eventType: 'UPDATE', new: { id: 2, title: 'eggs' }, old: { id: 2, title: 'milk' } })
  })

  it('passes over an update that takes the row out of the filter, as realtime-js would not hear of it', () => {
    expect(changePayload(todos, { operation: 'update', key: { id: '2' }, old: { title: 'milk' }, subscriptions: [{ id: 0, effect: 'leave' }] }, at)).toBeUndefined()
  })

  it('hands a delete on with the key, or the row before with replica identity full', () => {
    expect(changePayload(todos, { operation: 'delete', key: { id: '2' }, subscriptions: [{ id: 0, effect: 'leave' }] }, at)).toEqual({ ...common, eventType: 'DELETE', new: {}, old: { id: 2 } })
    expect(changePayload(todos, { operation: 'delete', key: { id: '2' }, old: { title: 'milk' }, subscriptions: [{ id: 0, effect: 'leave' }] }, at)).toEqual({ ...common, eventType: 'DELETE', new: {}, old: { id: 2, title: 'milk' } })
  })

  it('passes over an operation realtime-js has no event for, such as a truncate', () => {
    expect(changePayload(todos, { operation: 'truncate', key: {} }, at)).toBeUndefined()
  })
})
