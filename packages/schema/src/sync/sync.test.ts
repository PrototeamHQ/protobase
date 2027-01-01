import { describe, expect, it } from 'vitest'
import { f, resource, syncSource, type SyncPush, type SyncRule } from '../index'

const crm = syncSource({ name: 'crm', label: 'CRM', url: 'https://crm.test', every: '1 minute' })

const contacts = (map: Record<string, SyncRule>, into = 'external_id', push?: SyncPush) =>
  resource('contacts').table('contacts')
    .fields({ id: f.integer().readOnly(), external_id: f.text().optional().readOnly(), email: f.text().optional().readOnly(), note: f.text().optional(), photo: f.file().optional().readOnly(), secret: f.text().optional().readOnly().sensitive(), twice: f.integer().optional().formula('id * 2'), place: f.relation('places').columns(['land', 'code']).optional().readOnly(), deleted_at: f.timestamp().optional().readOnly() })
    .primaryKey((r) => r.id)
    .softDelete((r) => r.deleted_at)
    .sync(crm, { path: 'contacts', rows: 'rows', key: { from: 'id', into }, everything: () => ({}), changed: () => ({}), map, ...(push && { push }) })

describe('a resource with a sync', () => {
  it('has the source and the filled fields in its model, and keeps history', () => {
    const model = contacts({ email: 'mail' }).toModel()
    expect(model.sync).toEqual({ source: 'crm', label: 'CRM', key: 'external_id', fields: ['email'], pushed: [], creates: false })
    expect(model.history).toBeTruthy()
  })

  const update: SyncPush['update'] = ({ key, body }) => ({ method: 'PATCH', path: `contacts/${key}`, body })

  it('sends back the fields people may change whose value has a place in the source', () => {
    const synced = (map: Record<string, SyncRule>, push: SyncPush = { update }) => contacts(map, 'external_id', push).toModel().sync!
    expect(synced({ note: 'note', email: 'mail' }).pushed).toEqual(['note'])
    expect(synced({ note: { from: (row) => row.note, to: (note) => ({ note }) } }).pushed).toEqual(['note'])
    expect(synced({ note: 'note' }).creates).toBe(false)
    expect(synced({ note: 'note' }, { update, create: { request: ({ id, body }) => ({ method: 'POST', path: 'contacts', body: { id, ...body } }), key: 'id' } }).creates).toBe(true)
  })

  it('is refused for a field people may change that a function fills, without how it goes back', () => {
    expect(() => contacts({ note: (row) => row.note }, 'external_id', { update }).toModel()).toThrow('fills "note", which must be readOnly(), as a change made here would not reach the source')
  })

  it('keeps what the history leaves out, set before the sync or after it', () => {
    const bare = resource('contacts').table('contacts').fields({ id: f.integer().readOnly(), external_id: f.text().optional().readOnly(), visits: f.integer().optional() }).primaryKey((r) => r.id)
    const spec = { path: 'contacts', rows: 'rows', key: { from: 'id', into: 'external_id' }, everything: () => ({}), changed: () => ({}), map: {} }
    for (const built of [bare.history({ ignore: ['visits'] }).sync(crm, spec), bare.sync(crm, spec).history({ ignore: ['visits'] })]) expect(built.toModel()).toMatchObject({ history: true, historyIgnore: ['visits'] })
  })

  it.each([
    [contacts({ nickname: 'nick' }), 'fills "nickname", which is not a field'],
    [contacts({ note: 'note' }), 'fills "note", which must be readOnly(), as a change made here would not reach the source'],
    [contacts({ secret: 'secret' }), 'fills "secret", which is sensitive or computed'],
    [contacts({ email: { from: 'mail', matchBy: 'external_id' } }), 'finds "email" by "external_id", but it is no relation'],
    [contacts({ external_id: 'id' }), 'fills "external_id", which already keeps the source\'s id'],
    [contacts({ id: 'number' }), 'fills "id", which is the key'],
    [contacts({ photo: 'photo' }), 'fills "photo", which is a file field: a sync cannot fill one'],
    [contacts({}, 'remote'), 'keeps the source\'s id in "remote", which is not a field'],
    [contacts({}, 'note'), 'keeps the source\'s id in "note", which must be readOnly(), as Protobase writes it'],
    [contacts({}, 'id'), 'keeps the source\'s id in "id", which is the key'],
    [contacts({}, 'photo'), 'keeps the source\'s id in "photo", which is a file field: a sync cannot fill one'],
    [contacts({}, 'secret'), 'keeps the source\'s id in "secret", which is sensitive or computed'],
    [contacts({}, 'twice'), 'keeps the source\'s id in "twice", which is sensitive or computed'],
    [contacts({}, 'place'), 'keeps the source\'s id in "place", which is a relation of several columns: a sync cannot fill one'],
    [contacts({}, 'deleted_at'), 'keeps the source\'s id in "deleted_at", which says when a record was deleted'],
  ])('is refused for what cannot be kept in step', (built, problem) => {
    expect(() => built.toModel()).toThrow(`Resource "contacts": sync with "crm" ${problem}`)
  })
})

describe('a sync source', () => {
  it('goes by its name when it has no label, which may hold only letters, digits and "_"', () => {
    expect(syncSource({ name: 'crm', url: 'https://crm.test', every: '1 minute' }).label).toBe('crm')
    expect(() => syncSource({ name: 'my crm', url: 'https://crm.test', every: '1 minute' })).toThrow('may only hold letters, digits and "_"')
  })
})
