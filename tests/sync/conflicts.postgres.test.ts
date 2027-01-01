import { describe, expect, it } from 'vitest'
import type { SyncConflict } from '@protobase/schema'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import type { AppOptions } from './synced-app'
import { sqlOf } from './synced-app'
import { withApp } from './with-app'

describe.skipIf(!(await postgresTemplateReady('jobs')))('a field changed on both sides', () => {
  const { openWithContact } = withApp()

  /** Ours goes from 1 to 2 and waits; theirs from 1 to 10. */
  const bothChanged = async (options: AppOptions = {}) => {
    const opened = await openWithContact({ failsWrites: true }, options)
    const { app, crm, theirs, id } = opened
    await app.save(id, { score: 2 })
    await app.settled()
    crm.behaviour.failsWrites = false
    const tried = crm.writes().length
    crm.update('contacts', theirs.id, { score: 10, email: 'theirs@crm.test' })
    await app.poll()
    return { ...opened, sent: () => crm.writes().slice(tried).map((one) => one.body) }
  }

  it('is a conflict: ours stays here, theirs is kept beside it, ours is not sent over it, and the other field is taken', async () => {
    const { app, crm, theirs, id, sent } = await bothChanged()
    expect(await app.pending()).toMatchObject([{ field: 'score', old_value: 1, new_value: 2, source_value: 10, state: 'conflict', actor: 'user-ada' }])
    expect(await app.contact(theirs.id)).toMatchObject({ score: 2, email: 'theirs@crm.test' })
    await app.poll()
    expect(sent()).toEqual([])
    expect(crm.records.contacts.get(theirs.id)!.score).toBe(10)
    expect(await app.recordSync(id)).toMatchObject({
      source: 'crm', held: false, in_source: true,
      items: [{ field: 'score', state: 'conflict', refusal: null, reason: null, old_value: 1, new_value: 2, source_value: 10, changed_by: { id: 'user-ada' }, source_at: crm.records.contacts.get(theirs.id)!.modified }],
    })
    expect(await app.issues()).toMatchObject([{ kind: 'conflict', resource: 'contacts', field: 'score', new_value: 2, source_value: 10, changed_by_name: 'user-ada', record_url: `/contacts/${id}` }])
  })

  it('takes theirs when its author drops ours, without sending anything', async () => {
    const { app, theirs, id, sent } = await bothChanged()
    expect((await app.settle(id, { score: 'theirs' })).items).toEqual([])
    await app.settled()
    expect((await app.contact(theirs.id)).score).toBe(10)
    expect(await app.issues()).toEqual([])
    expect(sent()).toEqual([])
    expect((await app.history(id))[0]).toMatchObject({ changed: ['score'], actor: { id: 'user-ada' }, via: 'sync:crm' })
  })

  it('sends ours when its author keeps it', async () => {
    const { app, crm, theirs, id, sent } = await bothChanged()
    await app.settle(id, { score: 'ours' })
    await app.settled()
    await app.poll()
    expect(sent()).toEqual([{ score: 2 }])
    expect(crm.records.contacts.get(theirs.id)!.score).toBe(2)
    expect(await app.pending()).toEqual([])
  })

  it('is hidden from its author who ignores it, until the source changes it again, and stays in the admins\' list', async () => {
    const { app, crm, theirs, id, sent } = await bothChanged()
    await app.ignore(id, ['score'], 'user-ben')
    expect((await app.recordSync(id)).items).toMatchObject([{ state: 'conflict', ignored: false }])
    await app.ignore(id, ['score'])
    await app.poll()
    expect((await app.recordSync(id)).items).toMatchObject([{ state: 'conflict', ignored: true, new_value: 2, source_value: 10 }])
    expect(await app.issues()).toMatchObject([{ kind: 'conflict', field: 'score' }])
    crm.update('contacts', theirs.id, { score: 11 })
    await app.poll()
    expect((await app.recordSync(id)).items).toMatchObject([{ state: 'conflict', ignored: false, source_value: 11 }])
    expect(sent()).toEqual([])
  })

  it('shows to whoever changes the field after its author ignored it', async () => {
    const { app, id } = await bothChanged()
    await app.ignore(id, ['score'])
    await app.save(id, { score: 3 }, 'user-ben')
    expect((await app.recordSync(id)).items).toMatchObject([{ state: 'conflict', ignored: false, new_value: 3, changed_by: { id: 'user-ben' } }])
  })

  it('is over when both sides end up with the same value, from either side', async () => {
    const { app, crm, theirs, id } = await bothChanged()
    crm.update('contacts', theirs.id, { score: 2 })
    await app.poll()
    expect(await app.pending()).toEqual([])
    crm.behaviour.failsWrites = true
    await app.save(id, { score: 5 })
    await app.settled()
    crm.behaviour.failsWrites = false
    crm.update('contacts', theirs.id, { score: 6 })
    await app.poll()
    await app.save(id, { score: 6 })
    expect(await app.pending()).toEqual([])
  })

  it('is over when the source puts its value back, and ours is sent', async () => {
    const { app, crm, theirs } = await bothChanged()
    crm.update('contacts', theirs.id, { score: 1 })
    await app.poll()
    expect(crm.records.contacts.get(theirs.id)!.score).toBe(2)
  })

  // The nearest level that says something wins: the field, then the resource, then the source.
  const levels: Array<[string, AppOptions, SyncConflict]> = [
    ['the source', { conflict: 'theirs' }, 'theirs'],
    ['the resource over the source', { conflict: 'theirs', resourceConflict: 'ours' }, 'ours'],
    ['the field over the resource', { conflict: 'ours', resourceConflict: 'ours', scoreConflict: 'theirs' }, 'theirs'],
    ['the field, to ask', { conflict: 'theirs', scoreConflict: 'ask' }, 'ask'],
  ]
  it.each(levels)('follows %s', async (_level, options, strategy) => {
    const { app, crm, theirs, sent } = await bothChanged(options)
    await app.poll()
    const both = [(await app.contact(theirs.id)).score, crm.records.contacts.get(theirs.id)!.score]
    expect(both).toEqual({ theirs: [10, 10], ours: [2, 2], ask: [2, 10] }[strategy])
    expect(sent()).toEqual(strategy === 'ours' ? [{ score: 2 }] : [])
    expect((await app.pending()).map((one) => one.state)).toEqual(strategy === 'ask' ? ['conflict'] : [])
  })

  it('is seen before a change is sent, also when no poll has brought theirs yet', async () => {
    const { app, crm, theirs, id } = await openWithContact()
    crm.update('contacts', theirs.id, { score: 10 })
    await app.save(id, { score: 2 })
    await app.settled()
    expect(crm.writes()).toEqual([])
    expect(await app.pending()).toMatchObject([{ state: 'conflict', source_value: 10 }])
  })

  it('is a conflict when the source moved a relation we emptied to a record that is not here yet, which is filled in only once theirs is chosen', async () => {
    const { app, crm, theirs, id } = await openWithContact()
    const first = crm.create('companies', { name: 'First' })
    await app.poll()
    crm.update('contacts', theirs.id, { company: { id: first.id } })
    await app.poll()
    crm.update('contacts', theirs.id, { company: { id: 'later' } })
    await app.save(id, { company_id: null })
    await app.settled()
    expect(await app.pending()).toMatchObject([{ field: 'company_id', state: 'conflict', new_value: null, source_value: null }])
    expect(crm.writes()).toEqual([])
    crm.create('companies', { id: 'later', name: 'Later' })
    await app.poll()
    await app.poll()
    expect((await app.contact(theirs.id)).company_id).toBeNull()
    await app.settle(id, { company_id: 'theirs' })
    await app.poll()
    expect(await app.all(sqlOf('select c.name from contacts t join companies c on c.id = t.company_id'))).toEqual([{ name: 'Later' }])
    expect(await app.pending()).toEqual([])
  })

  it('is none when we fill a relation the source has to a record that is not here, and it still has that', async () => {
    const { app, crm, theirs, id } = await openWithContact({}, {}, { company: { id: 'never here' } })
    const here = crm.create('companies', { name: 'Here' })
    await app.poll()
    const [{ id: company }] = await app.all(sqlOf('select id from companies')) as [{ id: number }]
    await app.save(id, { company_id: company })
    await app.settled()
    expect(crm.records.contacts.get(theirs.id)!.company).toEqual({ id: here.id })
    await app.poll()
    expect(await app.pending()).toEqual([])
  })

  it('waits for a person when theirs counts but cannot be taken, as another value of the row breaks a rule of the table', async () => {
    const { app, crm, theirs, id } = await openWithContact({}, { conflict: 'theirs' })
    crm.update('contacts', theirs.id, { phone: '3', score: 5000 })
    await app.save(id, { phone: '2' })
    await app.settled()
    expect(await app.contact(theirs.id)).toMatchObject({ phone: '2', score: 1 })
    expect(await app.pending()).toMatchObject([{ field: 'phone', state: 'conflict', new_value: '2', source_value: '3' }])
    expect(crm.writes()).toEqual([])
    crm.update('contacts', theirs.id, { score: 5 })
    await app.poll()
    expect(await app.contact(theirs.id)).toMatchObject({ phone: '3', score: 5 })
    expect(await app.pending()).toEqual([])
  })

  it('takes the right to change a field to settle it', async () => {
    const { app, id } = await bothChanged()
    await expect(app.settle(id, { name: 'theirs' })).rejects.toThrow('forbidden-fields')
    await expect(app.settle(id, { score: 'both' as 'ours' })).rejects.toThrow('invalid-body')
  })

  it('is read and settled by a key of any text', async () => {
    const { app, crm, theirs, id } = await openWithContact({}, { keyAs: 'text' })
    const path = `contacts/${encodeURIComponent(id)}`
    crm.update('contacts', theirs.id, { score: 10, phone: '9' })
    await app.ask('PATCH', path, { score: 2, phone: '2' })
    await app.settled()
    expect(await app.ask('GET', `${path}:sync`)).toMatchObject({ in_source: true, items: [{ field: 'phone', state: 'conflict' }, { field: 'score', state: 'conflict' }] })
    expect(await app.ask('POST', `${path}:settle`, { keep: { score: 'theirs', phone: 'ours' } })).toMatchObject({ items: [{ field: 'phone', state: 'waiting' }] })
    await app.settled()
    expect(await app.contact(theirs.id)).toMatchObject({ score: 10, phone: '2' })
    expect(crm.records.contacts.get(theirs.id)).toMatchObject({ score: 10, phone: '2' })
  })
})
