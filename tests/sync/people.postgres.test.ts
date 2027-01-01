import { describe, expect, it } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { sqlOf } from './synced-app'
import { withApp } from './with-app'

describe.skipIf(!(await postgresTemplateReady('jobs')))('people with an account on both sides', () => {
  const { open, openWithContact } = withApp()

  it('has a change made there as theirs in the history, by the system for whoever is not known here', async () => {
    const { app, crm, theirs, id } = await openWithContact({}, { users: true }, { author: 'p1' })
    crm.update('contacts', theirs.id, { score: 5 }, 'p2')
    await app.poll()
    crm.update('contacts', theirs.id, { score: 6 }, 'p9')
    await app.poll()
    crm.update('contacts', theirs.id, { score: 7 }, 'robot')
    await app.poll()
    expect((await app.history(id)).map((one) => [one.operation, one.actor, one.via])).toEqual([
      ['update', { id: 'sync:crm', name: 'CRM' }, 'sync:crm'],
      ['update', { id: 'sync:crm', name: 'CRM' }, 'sync:crm'],
      ['update', { id: 'user-ben' }, 'sync:crm'],
      ['create', { id: 'user-ada' }, 'sync:crm'],
    ])
    crm.remove('contacts', theirs.id, 'p2')
    await app.poll()
    expect(await app.all(sqlOf(`select actor_id from changes.history where operation = 'delete'`))).toEqual([{ actor_id: 'user-ben' }])
    expect(crm.requests.filter((one) => one.path.startsWith('/people'))).toHaveLength(2)
  })

  it('sends each person\'s changes as theirs, and as the app for whoever the source does not know', async () => {
    const { app, crm, theirs, id } = await openWithContact({ failsWrites: true }, { users: true })
    await app.save(id, { phone: '2' }, 'user-ben')
    await app.settled()
    await app.save(id, { score: 2, email: 'two@crm.test' }, 'user-robin')
    crm.behaviour.failsWrites = false
    crm.requests.length = 0
    await app.poll()
    expect(crm.writes().map(({ author, body }) => [author, body])).toEqual([['p2', { phone: '2' }], ['robot', { score: 2, email: 'two@crm.test' }]])
    await app.poll()
    expect(await app.pending()).toEqual([])
    expect((await app.contact(theirs.id))).toMatchObject({ phone: '2', score: 2 })
  })

  it('makes a record there whole, as whoever made it, also when someone else changed it before it left', async () => {
    const app = await open({ failsWrites: true }, { users: true })
    await app.poll()
    const id = await app.add({ email: 'ours@app.test', phone: '5', score: 3 }, 'user-ben')
    await app.settled()
    await app.save(id, { phone: '6' }, 'user-ada')
    app.crm.behaviour.failsWrites = false
    app.crm.requests.length = 0
    await app.poll()
    expect(app.crm.writes()).toMatchObject([{ method: 'POST', author: 'p2', body: { email: 'ours@app.test', phone: '6', score: 3 } }])
  })

  it('says who changed the field there when it is a conflict, by their name there', async () => {
    const { app, crm, theirs, id } = await openWithContact({}, { users: true })
    crm.update('contacts', theirs.id, { score: 10 }, 'p2')
    await app.save(id, { score: 2 })
    await app.settled()
    expect((await app.recordSync(id)).items).toMatchObject([{ field: 'score', source_by: 'Ben', source_at: expect.any(String) }])
    expect(await app.issues()).toMatchObject([{ kind: 'conflict', source_by: 'Ben' }])
  })

  it('gives a change back to its author when the source lets them not make it, or takes their sign-in no more, and another may send it', async () => {
    const { app, crm, theirs, id } = await openWithContact({ forbids: (author) => (author === 'p2' ? { why: 'Ben may not edit contacts' } : undefined) }, { users: true, ownSignIn: true })
    await app.save(id, { score: 5 }, 'user-ben')
    await app.settled()
    expect(await app.issues()).toMatchObject([{ kind: 'forbidden', field: 'score', reason: 'Ben may not edit contacts', changed_by: 'user-ben' }])
    crm.behaviour.signsOut = 'p1'
    await app.save(id, { phone: '2' }, 'user-ada')
    await app.settled()
    expect((await app.issues()).map((one) => [one.field, one.kind])).toEqual([['score', 'forbidden'], ['phone', 'forbidden']])
    expect((await app.recordSync(id)).held).toBe(false)
    delete crm.behaviour.signsOut
    await app.settle(id, { score: 'ours', phone: 'ours' }, 'user-ada')
    await app.settled()
    expect(crm.records.contacts.get(theirs.id)).toMatchObject({ score: 5, phone: '2', author: 'p1' })
  })

  it('holds everyone\'s changes when the app\'s own token does not work, though each names its person', async () => {
    const { app, crm, theirs, id } = await openWithContact({}, { users: true, readFirst: false })
    // Who our people are is known by then, so the change is the first request.
    await app.save(id, { score: 5 }, 'user-ben')
    await app.settled()
    crm.behaviour.tokenRevoked = true
    await app.save(id, { phone: '2' }, 'user-ben')
    await app.settled()
    expect(await app.pending()).toContainEqual(expect.objectContaining({ field: 'phone', state: 'waiting' }))
    expect((await app.recordSync(id)).held).toBe(true)
    crm.behaviour.tokenRevoked = false
    await app.poll()
    expect(crm.records.contacts.get(theirs.id)).toMatchObject({ phone: '2', author: 'p2' })
  })
})
