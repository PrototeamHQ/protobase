import { describe, expect, it } from 'vitest'
import { f, resource, type ResourceModel } from '@protobase/schema'
import { notificationsErrors, readsNotifications } from './view-conversation-notifications'

const channels = resource('channels').table('channels').fields({ id: f.integer().readOnly(), name: f.text() }).primaryKey((r) => r.id).toModel()

const settings = resource('notification_settings')
  .table('notification_settings')
  .fields({
    id: f.integer().readOnly(),
    user_id: f.text().readOnly().filterable(),
    channel_id: f.relation('channels').filterable(),
    level: f.enum(['all', 'mentions', 'nothing']).default('all'),
    muted: f.boolean().optional(),
    note: f.text(),
  })
  .primaryKey((r) => r.id)
  .author((r) => r.user_id)
  .toModel()

const models = { channels, notification_settings: settings }
const setting = { resource: 'notification_settings', field: 'channel_id', level: 'level', muted: 'muted' }

const withField = (name: string, change: object): ResourceModel => ({ ...settings, fields: { ...settings.fields, [name]: { ...settings.fields[name]!, ...change } } })
const without = (...names: string[]): ResourceModel => ({ ...settings, fields: Object.fromEntries(Object.entries(settings.fields).filter(([name]) => !names.includes(name))) })

describe('notificationsErrors', () => {
  it('takes a per-reader resource with a level, a mute or both', () => {
    expect(notificationsErrors(setting, 'channels', models)).toEqual([])
    expect(notificationsErrors({ ...setting, level: undefined }, 'channels', models)).toEqual([])
    expect(notificationsErrors({ ...setting, muted: undefined }, 'channels', models)).toEqual([])
  })

  it('needs something to set', () => {
    expect(notificationsErrors({ resource: 'notification_settings', field: 'channel_id' }, 'channels', models)).toEqual(['names neither a level nor muted, so there is nothing to set'])
  })

  it('names a level that is no enum, a mute that is no boolean and a field that is no relation to the record', () => {
    expect(notificationsErrors({ ...setting, field: 'note', level: 'note', muted: 'note' }, 'channels', models)).toEqual([
      'field: "note" on notification_settings is not filterable',
      'level: "note" is text; its values are the levels offered, so it is an enum field',
      'muted: "note" is text; it mutes the record, so it is a boolean field',
    ])
    expect(notificationsErrors({ ...setting, resource: 'nope' }, 'channels', models)).toEqual(['unknown resource "nope"'])
  })

  it('needs a default or null for the value a first change of the other leaves out', () => {
    expect(notificationsErrors(setting, 'channels', { ...models, notification_settings: withField('muted', { nullable: false }) })).toEqual([
      'muted: "muted" has no default and is not nullable, so a first change of the other cannot create the setting',
    ])
    expect(notificationsErrors(setting, 'channels', { ...models, notification_settings: withField('level', { default: undefined }) })).toEqual([
      'level: "level" has no default and is not nullable, so a first change of the other cannot create the setting',
    ])
    expect(notificationsErrors({ ...setting, muted: undefined }, 'channels', { ...models, notification_settings: withField('level', { default: undefined }) })).toEqual([])
  })

  it('finds the reader by a filterable author and sends the fields it sets', () => {
    expect(notificationsErrors(setting, 'channels', { ...models, notification_settings: { ...settings, author: undefined } })).toEqual(["notification_settings has no .author(), so it cannot keep each reader's own setting"])
    expect(notificationsErrors(setting, 'channels', { ...models, notification_settings: withField('user_id', { filterable: false }) })).toEqual([
      '"user_id" on notification_settings is not filterable, so a reader\'s own setting cannot be found',
    ])
    expect(notificationsErrors(setting, 'channels', { ...models, notification_settings: withField('muted', { readOnly: true }) })).toEqual(['muted: "muted" is read-only on notification_settings'])
  })
})

describe('readsNotifications', () => {
  it('holds while the caller reads the author and every field the setting names', () => {
    expect(readsNotifications(setting, models)).toBe(true)
    expect(readsNotifications({ ...setting, level: undefined }, { ...models, notification_settings: without('level') })).toBe(true)
    expect(readsNotifications(setting, { ...models, notification_settings: without('level') })).toBe(false)
    expect(readsNotifications(setting, { ...models, notification_settings: without('user_id') })).toBe(false)
    expect(readsNotifications(setting, { channels })).toBe(false)
  })
})
